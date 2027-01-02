import { type LiveEngine, type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import type { Monitor, Region } from "@/contracts/monitor.ts";
import { createDetours } from "@/google/detours/detours.ts";
import { createIntentTriggers } from "@/google/detours/intent-triggers.ts";
import { createSpeechRecord } from "@/google/detours/speech-record.ts";
import type { Logger } from "@/google/ports.ts";
import type { SharedView } from "@/google/shared-view.ts";
import type { GeminiAsker } from "@/google/text/ask-gemini.ts";
import { createEmitter } from "@/lib/emitter.ts";

import { createLiveEventSink } from "./live-event-sink.ts";

// Live's own voice cannot be asked to say a given text; while it is the chosen one, this voice of
// Gemini's reads out what the text path answered
const ANSWER_VOICE = "ursa";

interface SpokenAnswer {
  readonly text: string;
  readonly voice: string;
}

/** The direct Live connection, as much of it as this engine drives. */
export interface AccountLive {
  readonly engine: LiveEngine;
  playSample(sample: SpokenAnswer): Promise<void>;
  // Stops this very one and no other: the voices being tried on the card are said the same way
  stopSample(sample: SpokenAnswer): void;
  conversationId(): string | undefined;
  continueIn(id: string): Promise<void>;
  // Another connection goes on with the conversation, after a drop or a `continueIn`; hands back the way
  // to unsubscribe
  onTakenOver(listener: () => void): () => void;
}

/**
 * The Google-account engine: the direct Live connection with the account on it, plus what Live itself
 * cannot do there. A request for a Google app or a link is asked as text in the same conversation, its
 * answer is said and shown, and Live goes on knowing it.
 */
export function createGoogleEngine({
  live,
  ask,
  voice,
  view,
  log,
  now = Date.now
}: {
  live: AccountLive;
  ask: GeminiAsker;
  voice: () => string | null;
  view: SharedView;
  log: Logger;
  now?: () => number;
}) {
  const { engine } = live;
  const events = createEmitter<LiveEvent>();
  const sink = createLiveEventSink(events.emit);
  const speech = createSpeechRecord();
  // The last one read out, which may still be heard
  let answer: SpokenAnswer | undefined;

  function stopAnswer() {
    if (answer) {
      live.stopSample(answer);
    }
  }

  const detours = createDetours({
    host: {
      ask: question =>
        ask({
          ...question,
          conversationId: live.conversationId()
        }),
      continueIn: id => live.continueIn(id),
      say(text) {
        answer = {
          text,
          voice: voice() ?? ANSWER_VOICE
        };
        return live.playSample(answer);
      }
    },
    readScreen: () =>
      view.read({
        monitor: engine.monitor,
        region: engine.region
      }),
    log,
    now,
    sink,
    speech
  });
  const triggers = createIntentTriggers({
    detours,
    speech,
    sink,
    now
  });
  const unsubscribe = engine.onEvent(event => {
    if (event.kind !== LiveEventKind.TRANSCRIPT) {
      events.emit(event);
      return;
    }

    // The person talks over an answer being read out
    if (event.isUser) {
      stopAnswer();
    }

    triggers.onCaption(event);
  });
  // The next connection knows nothing of words that are not final by now
  const unsubscribeTakeOvers = live.onTakenOver(() => {
    speech.open = undefined;
  });

  return {
    kind: engine.kind,
    reportsLevels: engine.reportsLevels,
    get monitor() {
      return engine.monitor;
    },
    get isMuted() {
      return engine.isMuted;
    },
    set isMuted(isMuted: boolean) {
      engine.isMuted = isMuted;
    },
    get region() {
      return engine.region;
    },
    set region(region: Region | undefined) {
      engine.region = region;
    },
    get isCameraShared() {
      return view.isUsingCamera;
    },
    onEvent: events.subscribe,
    useCamera: isOn => view.useCamera(isOn),
    start: () => engine.start(),
    share: (monitor: Monitor) => engine.share(monitor),
    async dispose() {
      triggers.dispose();
      unsubscribe();
      unsubscribeTakeOvers();
      // At once: the camera does not stay on for as long as the connection takes to end
      await Promise.all([engine.dispose(), view.close()]);
      events.clear();
    }
  } satisfies LiveEngine;
}
