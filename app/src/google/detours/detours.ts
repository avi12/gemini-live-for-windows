import type { ScreenView } from "@gemini-live/protocol/screen-view";

import type { LiveEventSink } from "@/google/engine/live-event-sink.ts";
import type { Logger } from "@/google/ports.ts";

import { webSearchPrompt } from "./screen-prompt.ts";
import { closeUtterance, type SpeechRecord, type Utterance } from "./speech-record.ts";
import { appName } from "./spoken-intent.ts";
import { runTextDetour, type TextTurnHost } from "./text-turn.ts";

/** What the person asked for, and the signal that is aborted once it is not wanted any more. */
interface Request {
  utterance: Utterance;
  signal: AbortSignal;
}

// The requests Live cannot serve, answered another way: Google apps and web searches through Gemini's
// text path, whose links come back as chips.
export function createDetours({
  readScreen,
  ...text
}: {
  host: TextTurnHost;
  readScreen: () => Promise<ScreenView | null>;
  log: Logger;
  now: () => number;
  sink: LiveEventSink;
  speech: SpeechRecord;
}) {
  const { speech } = text;
  return {
    runAppAction: ({ utterance, signal }: Request) =>
      runTextDetour({
        ...text,
        signal,
        statusText: `Checking ${appName(utterance.text)}…`,
        buildPrompt: () =>
          Promise.resolve(
            closeUtterance({
              speech,
              utterance
            })
          )
      }),
    runWebSearch: ({ utterance, signal }: Request) =>
      runTextDetour({
        ...text,
        signal,
        statusText: "Searching the web…",
        async buildPrompt() {
          const screen = await readScreen();
          return webSearchPrompt({
            request: closeUtterance({
              speech,
              utterance
            }),
            screen,
            lastGeminiLine: speech.lastGeminiLine
          });
        }
      })
  };
}

export type Detours = ReturnType<typeof createDetours>;
