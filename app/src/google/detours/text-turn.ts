import { LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { LiveEventSink } from "@/google/engine/live-event-sink.ts";
import type { Logger } from "@/google/ports.ts";
import type { TextAnswer } from "@/google/text/text-answer.ts";
import { delay } from "@/lib/delay.ts";
import { errorMessage } from "@/lib/error-message.ts";

import type { SpeechRecord } from "./speech-record.ts";

// Gemini starts answering a moment after the request; its captions stop growing when it has finished
// (the voice is a beat behind the text). Neither wait outlasts the cap, in case nobody ever stops.
const ANSWER_START_GRACE_MS = 3000;
const SPEECH_SETTLE_MS = 1800;
const MAX_SPEECH_WAIT_MS = 20_000;
const SPEECH_POLL_MS = 150;

/** What a text turn needs of the running conversation. */
export interface TextTurnHost {
  ask(question: { prompt: string; signal: AbortSignal }): Promise<TextAnswer>;
  // Live goes on knowing what the answer said
  continueIn(conversationId: string): Promise<void>;
  // Says the answer in Gemini's voice
  say(text: string): Promise<void>;
}

interface TextDetour {
  host: TextTurnHost;
  sink: LiveEventSink;
  log: Logger;
  now: () => number;
  speech: SpeechRecord;
  // Aborted when the person ends the conversation, and what they asked is then not done any more
  signal: AbortSignal;
  // Shown while the request is being answered
  statusText: string;
  buildPrompt: () => Promise<string>;
}

type Listening = Pick<TextDetour, "signal" | "speech" | "now">;

async function waitWhile({ signal, now, isNeeded }: Pick<Listening, "signal" | "now"> & { isNeeded: () => boolean }) {
  const startedAt = now();
  while (!signal.aborted && now() - startedAt < MAX_SPEECH_WAIT_MS && isNeeded()) {
    await delay(SPEECH_POLL_MS);
  }

  signal.throwIfAborted();
}

// Until neither has said anything for a moment
function waitForSilence({ signal, speech, now }: Listening) {
  return waitWhile({
    signal,
    now,
    isNeeded: () => now() - speech.lastCaptionAt < SPEECH_SETTLE_MS
  });
}

// Gemini gets a short grace to start answering the request first
async function waitForGeminiToFinish(listening: Listening) {
  const { signal, speech, now } = listening;
  const askedAt = now();
  await waitWhile({
    signal,
    now,
    isNeeded: () => now() - askedAt < ANSWER_START_GRACE_MS && speech.lastGeminiCaptionAt < askedAt
  });
  await waitForSilence(listening);
}

/**
 * Lets Gemini finish what it is saying first, then asks the prompt it builds: Google answers nothing
 * else in a conversation while a turn of Live's is going on in it.
 */
export async function runTextDetour({ host, sink, log, now, speech, signal, statusText, buildPrompt }: TextDetour) {
  const listening = {
    signal,
    speech,
    now
  };
  sink.status(statusText);
  try {
    await waitForGeminiToFinish(listening);
    const prompt = await buildPrompt();
    signal.throwIfAborted();
    const answer = await host.ask({
      prompt,
      signal
    });
    log.write(`text turn: ${answer.text.length} chars, ${answer.links.length} links back`);
    // They may have gone on talking meanwhile, and connecting again would cut them off
    await waitForSilence(listening);
    speech.lastGeminiLine = answer.text;
    sink.transcript({
      text: answer.text,
      isUser: false
    });

    if (answer.links.length > 0) {
      sink.emit({
        kind: LiveEventKind.LINKS,
        links: answer.links
      });
    }

    await host.continueIn(answer.conversationId);
    signal.throwIfAborted();
    sink.status(LiveStatus.LISTENING);
    await host.say(answer.text);
  } catch (error) {
    if (signal.aborted) {
      return;
    }

    log.write(`text turn failed: ${errorMessage(error)}`);
    sink.status(LiveStatus.LISTENING);
  }
}
