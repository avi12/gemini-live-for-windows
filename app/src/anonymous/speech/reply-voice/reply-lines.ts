import type { ReplyAudio } from "@/anonymous/speech/reply-audio.ts";
import type { createSentenceSplitter, TimedText } from "@/anonymous/speech/sentences.ts";

export const SoundKind = {
  // Live's own sound goes straight to the speaker, as it comes
  DIRECT: "direct",
  // The speech service says each sentence in the chosen voice
  SPOKEN: "spoken",
  // That service failed on it, so each sentence is cut out of Live's own sound
  OWN: "own"
} as const;

type ReplySound =
  | {
      kind: typeof SoundKind.DIRECT;
      // When its first sound would be heard, had the speaker not run dry since
      startsAt: number;
    }
  | { kind: typeof SoundKind.SPOKEN | typeof SoundKind.OWN };

export interface Reply {
  readonly audio: ReplyAudio;
  readonly splitter: ReturnType<typeof createSentenceSplitter>;
  sound: ReplySound;
  isComplete: boolean;
}

export interface Line {
  readonly reply: Reply;
  readonly sentence: TimedText;
  // When it is heard to its end, on the clock; undefined while it waits to be said
  endsAt: number | undefined;
}

/** The sentences of the replies, in order, until each was heard to its end. */
export function createReplyLines(now: () => number) {
  let lines: Line[] = [];

  function forgetHeard() {
    const nowMs = now();
    const iUnheard = lines.findIndex(({ endsAt }) => endsAt === undefined || endsAt > nowMs);
    lines = iUnheard < 0 ? [] : lines.slice(iUnheard);
  }

  return {
    add(added: readonly Line[]) {
      forgetHeard();
      lines.push(...added);
    },
    /** What a reply says after its first `fromMs` is heard later than was thought. */
    delay({ reply, fromMs, byMs }: { reply: Reply; fromMs: number; byMs: number }) {
      for (const line of lines) {
        const { endsAt, sentence } = line;
        const isDelayed = endsAt !== undefined && line.reply === reply && sentence.endMs > fromMs;
        if (isDelayed) {
          line.endsAt = endsAt + byMs;
        }
      }
    },
    /** The first one that waits to be said. */
    next: () => lines.find(({ endsAt }) => endsAt === undefined),
    /** What was cut short, and all after it, waits to be said again. */
    rewind() {
      forgetHeard();
      for (const line of lines) {
        line.endsAt = undefined;
      }
    },
    clear() {
      lines = [];
    }
  };
}
