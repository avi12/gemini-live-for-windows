import type { LiveEventSink, TranscriptCaption } from "@/google/engine/live-event-sink.ts";
import { createMachine } from "@/lib/state/machine.ts";

import type { Detours } from "./detours.ts";
import { canTake, RequestEvent, RequestPhase, step } from "./request-phase.ts";
import { unescapeMarkdown } from "./screen-prompt.ts";
import { recordUserWords, type SpeechRecord, takeUtterance, type Utterance } from "./speech-record.ts";
import { classifyRefusal, classifyUtterance, IntentKind } from "./spoken-intent.ts";

// Long enough that the user's utterance has settled before the app acts on it, short enough to
// beat Gemini's spoken refusal most of the time
const INTENT_SETTLE_MS = 1100;

interface TextRequest {
  kind: IntentKind;
  utterance: Utterance;
}

// The first one whose own words plainly target a Google app or the web
function plainRequestIn(waiting: readonly Utterance[]) {
  for (const utterance of waiting) {
    const kind = classifyUtterance(utterance.text);
    if (kind) {
      const request: TextRequest = {
        kind,
        utterance
      };
      return request;
    }
  }

  return undefined;
}

// Decides when a caption means a request Live cannot serve, and hands it to the detours, one at a time
export function createIntentTriggers({
  detours,
  speech,
  sink,
  now
}: {
  detours: Detours;
  speech: SpeechRecord;
  sink: LiveEventSink;
  now: () => number;
}) {
  let settling: NodeJS.Timeout | undefined;
  const requests = createMachine<RequestPhase, RequestEvent>({
    initial: RequestPhase.QUIET,
    step: ({ state, event }) =>
      step({
        phase: state,
        event
      }),
    stayOf: phase => phase,
    // The timer runs while a request settles, anew with each of its words
    follow({ state }) {
      clearTimeout(settling);

      if (state === RequestPhase.SETTLING) {
        settling = setTimeout(onSettled, INTENT_SETTLE_MS);
      }
    }
  });

  // Has Gemini's text path answer a request, until it has or the conversation ends. The request is taken
  // first, so neither trigger fires for it again.
  async function answer({ kind, utterance }: TextRequest) {
    takeUtterance({
      speech,
      utterance
    });
    requests.send(RequestEvent.TAKEN);
    const request = {
      utterance,
      signal: requests.signal
    };
    try {
      await (kind === IntentKind.APP ? detours.runAppAction(request) : detours.runWebSearch(request));
    } finally {
      requests.send(RequestEvent.ANSWERED);
    }
  }

  // What the person said has stopped changing: what the text path can do is handled now, the oldest first
  function onSettled() {
    requests.send(RequestEvent.SETTLED);
    const request = plainRequestIn(speech.waiting);
    if (request) {
      void answer(request);
      return;
    }

    // Only the last thing they said can still turn out to be a request, by Gemini refusing it
    speech.waiting = speech.waiting.slice(-1);
  }

  // Gemini may get there first and refuse something the text path can do
  function onGeminiLine(line: string) {
    const kind = classifyRefusal(line);
    const utterance = speech.waiting.at(-1);
    const isRefused = kind !== undefined && utterance !== undefined && canTake(requests.state);
    if (!isRefused) {
      return;
    }

    const request = plainRequestIn(speech.waiting) ?? {
      kind,
      utterance
    };
    void answer(request);
  }

  return {
    onCaption(caption: TranscriptCaption) {
      const text = unescapeMarkdown(caption.text);
      sink.transcript({
        ...caption,
        text
      });
      speech.lastCaptionAt = now();

      if (!caption.isUser) {
        speech.lastGeminiLine = text;
        speech.lastGeminiCaptionAt = now();
        onGeminiLine(text);
        return;
      }

      recordUserWords({
        speech,
        text,
        isFinal: caption.isFinal
      });
      requests.send(RequestEvent.HEARD);
    },
    /** The conversation has ended: nothing is asked or said any more. */
    dispose() {
      requests.send(RequestEvent.END);
    }
  };
}
