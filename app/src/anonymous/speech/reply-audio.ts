import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";

const SAMPLE_BYTES = 2;
const WINDOW_MS = 10;
// How far from its estimated place a sentence's edge is looked for
const SEARCH_MS = 250;

/** The reply's own sound as it came, kept so that any sentence of it can be played again. */
export function createReplyAudio() {
  let pcm16 = Buffer.alloc(0);
  let pending: Uint8Array[] = [];
  let receivedBytes = 0;

  function all() {
    if (pending.length > 0) {
      pcm16 = Buffer.concat([pcm16, ...pending]);
      pending = [];
    }

    return pcm16;
  }

  function loudness({ sound, atMs }: { sound: Buffer; atMs: number }) {
    const start = atMs * REPLY_BYTES_PER_MS;
    const stop = Math.min(sound.length - 1, start + WINDOW_MS * REPLY_BYTES_PER_MS);
    let sum = 0;
    for (let i = start; i < stop; i += SAMPLE_BYTES) {
      sum += Math.abs(sound.readInt16LE(i));
    }

    return sum;
  }

  // The times come from the text, so an edge may sit inside a word: the quietest moment near it is the pause
  function edgeNear(givenMs: number) {
    const sound = all();
    const lastMs = Math.floor(sound.length / REPLY_BYTES_PER_MS);
    const isWithin = givenMs > 0 && givenMs < lastMs;
    if (!isWithin) {
      return givenMs > 0 ? lastMs : 0;
    }

    let best = Math.round(givenMs);
    let quietest = Number.POSITIVE_INFINITY;
    const from = Math.max(0, best - SEARCH_MS);
    const to = Math.min(lastMs - WINDOW_MS, best + SEARCH_MS);
    for (let atMs = from; atMs <= to; atMs += WINDOW_MS) {
      const level = loudness({
        sound,
        atMs
      });
      if (level < quietest) {
        quietest = level;
        best = atMs;
      }
    }

    return best;
  }

  return {
    /** How much of it came so far. */
    get durationMs() {
      return receivedBytes / REPLY_BYTES_PER_MS;
    },
    append(chunk: Uint8Array) {
      pending.push(chunk);
      receivedBytes += chunk.length;
    },
    slice({ startMs, endMs }: { startMs: number; endMs: number }) {
      const start = edgeNear(startMs) * REPLY_BYTES_PER_MS;
      const stop = edgeNear(endMs) * REPLY_BYTES_PER_MS;
      return new Uint8Array(all().subarray(start, stop));
    }
  };
}

export type ReplyAudio = ReturnType<typeof createReplyAudio>;
