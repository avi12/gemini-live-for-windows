// Like Svelte's guard on effects that set each other off: a freeze would say nothing of its cause
const MOST_ROUNDS = 1000;

/**
 * Lets several changes land as one. What follows from them runs once the outermost change is complete, so
 * it never sees one half made, and runs again for what it changed itself: what a Svelte batch does for
 * effects (svelte/src/internal/client/reactivity/batch.js, 5.58).
 *
 * For several machines that hang together and share one follower. One machine by itself has `createMachine`.
 */
export function createTurn({ follow }: { follow: () => void }) {
  let isInTurn = false;
  let isChanged = false;

  function settle() {
    for (let round = 0; isChanged; round += 1) {
      if (round === MOST_ROUNDS) {
        isChanged = false;
        throw new Error("What follows from a change keeps changing it without end");
      }

      isChanged = false;
      follow();
    }
  }

  function run<Result>(change: () => Result) {
    if (isInTurn) {
      return change();
    }

    isInTurn = true;
    try {
      return change();
    } finally {
      // Also after a change that broke: what it did change has to be followed
      try {
        settle();
      } finally {
        isInTurn = false;
      }
    }
  }

  function changed() {
    run(() => {
      isChanged = true;
    });
  }

  return {
    /** Makes changes together. Only up to the first await: what comes after it is a turn of its own. */
    run,
    /** Something changed: followed right away, or at the end of the turn it is part of. */
    changed
  };
}
