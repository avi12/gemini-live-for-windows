/**
 * Work that everyone who asks for it meanwhile shares, as Vite shares a file's transform between the
 * requests for it (`_pendingRequests`, vite/src/node/server/transformRequest.ts, 8.4).
 *
 * `forget` is for when what it is about to answer is out of date: whoever asks from then on has it done
 * anew, and the end of the older one does not pass for the end of the newer.
 */
export function createInFlight<Result>(work: () => Promise<Result>) {
  let current: Promise<Result> | undefined;

  return {
    ask() {
      if (current) {
        return current;
      }

      const started = work();
      current = started;

      function end() {
        if (current === started) {
          current = undefined;
        }
      }

      // Before anyone who asked hears of it, so that asking again at once has the work done anew
      void started.then(end, end);
      return started;
    },
    forget() {
      current = undefined;
    }
  };
}
