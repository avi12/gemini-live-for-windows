import { noop } from "@/lib/noop.ts";

/**
 * Work that has to be done one at a time, in the order it was asked for: writes to one file, grabs by one
 * worker. Work that fails tells whoever asked for it, and the next goes on.
 */
export function createQueue() {
  let last: Promise<unknown> = Promise.resolve();

  return {
    run<Result>(work: () => Result | Promise<Result>) {
      const result = last.then(work);
      last = result.catch(noop);
      return result;
    },
    /** Settles once everything asked for so far is done; never rejects. */
    get idle() {
      return last;
    }
  };
}
