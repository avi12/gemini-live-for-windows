import type { Mp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import { noop } from "@/lib/noop.ts";
import { createQueue } from "@/lib/state/queue.ts";

/**
 * Decodes the reply's MP3 chunks strictly in order and hands the PCM16 on. `cut` is the barge-in:
 * what is still being decoded is dropped, and the decoder forgets the half-heard frame so the next
 * reply starts clean.
 */
export function createAudioPipeline({
  decoder,
  onPcm16
}: {
  decoder: Mp3Decoder;
  onPcm16: (pcm16: Uint8Array) => void;
}) {
  const queue = createQueue();
  // What is given here is for the sound up to the next cut, which aborts it
  let uncut = new AbortController();
  let isClosed = false;

  // A chunk that cannot be decoded is passed over: the rest of the reply is still worth hearing
  function enqueue(work: () => void | Promise<void>) {
    if (isClosed) {
      return;
    }

    void queue.run(work).catch(noop);
  }

  function run(step: () => void) {
    const { signal } = uncut;
    enqueue(() => {
      if (!signal.aborted) {
        step();
      }
    });
  }

  function dropWaiting() {
    uncut.abort();
    uncut = new AbortController();
  }

  return {
    push: (mp3: Uint8Array) =>
      run(() => {
        const pcm16 = decoder.decode(mp3);
        if (pcm16.length > 0) {
          onPcm16(pcm16);
        }
      }),
    // Runs a step once the audio pushed before it is decoded; a cut drops it too
    run,
    cut() {
      dropWaiting();
      enqueue(() => decoder.reset());
    },
    // Same as cut, for a new generation that follows a finished one
    restart() {
      enqueue(() => decoder.reset());
    },
    async close() {
      if (isClosed) {
        return;
      }

      isClosed = true;
      dropWaiting();
      await queue.idle;
      decoder.free();
    }
  };
}
