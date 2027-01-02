import { errorMessage } from "@/lib/error-message.ts";
import type { AudioWorkerLink } from "@/media/audio/audio-duplex.ts";
import { AudioEventKind } from "@/media/audio/audio-protocol.ts";
import { spawnAppWorker } from "@/wiring/dev/dev-workers.ts";
import { WorkerEntry } from "@/wiring/dev/worker-entries.ts";

// A worker thread of its own for audio: its timers are plain libuv timers, not tied to the window's
// dispatcher, and the graph's polling never waits on painting. The end of the thread, by a crash or
// not, reaches the listener as a `threadEnded` event.
export function createAudioWorkerLink({ workerUrl }: { workerUrl: URL }) {
  const worker = spawnAppWorker({
    entry: WorkerEntry.AUDIO,
    url: workerUrl
  });
  return {
    post: (command, transfer = []) => worker.postMessage(command, [...transfer]),
    onMessage(listener) {
      function sayEnded(message: string) {
        listener({
          kind: AudioEventKind.THREAD_ENDED,
          message
        });
      }

      worker.on("message", listener);
      worker.on("error", error => sayEnded(errorMessage(error)));
      // Follows an error too, and then says nothing new
      worker.on("exit", () => sayEnded("The audio thread ended"));
    },
    async terminate() {
      await worker.terminate();
    }
  } satisfies AudioWorkerLink;
}
