// Runs a state machine, so that no machine has to get the order of things right by itself. Two rules,
// both taken from how Svelte runs effects (svelte/src/internal/client, 5.58: reactivity/batch.js and
// `getAbortSignal` in reactivity/effects.js):
//
// 1. One event at a time, to the end. An event sent while another is being followed waits for its turn,
//    so whoever follows a change never sees the state move under it.
// 2. Work belongs to the stay it was started in. Its signal is aborted the moment the machine moves on,
//    so a late answer is dropped by the one who waits for it, and never by a check somewhere else.

// Like Svelte's guard on effects that set each other off: a freeze would say nothing of its cause
const MOST_EVENTS_IN_A_ROW = 1000;

export interface Change<State, Event> {
  last: State;
  state: State;
  event: Event;
  // Aborted once the machine leaves the stay it is in now
  signal: AbortSignal;
}

/** Why work was aborted: the state it was for is over. */
export class StateLeftError extends Error {
  constructor() {
    super("The state this was for is over");
    this.name = "StateLeftError";
  }
}

/**
 * A machine in its first state, which nothing has followed yet.
 *
 * @param options - `step` says what an event makes of a state, and gives the same state back for an event
 * that means nothing to it. `follow` does what goes with a change, and is called after every event.
 * `stayOf` tells one stay from the next: work goes on for as long as it gives the same.
 */
export function createMachine<State, Event>({
  initial,
  step,
  stayOf,
  follow
}: {
  initial: State;
  step: (options: { state: State; event: Event }) => State;
  stayOf: (state: State) => unknown;
  follow: (change: Change<State, Event>) => void;
}) {
  let state = initial;
  let stay = new AbortController();
  let waiting: Event[] = [];
  let isBusy = false;

  function take(event: Event) {
    const last = state;
    state = step({
      state: last,
      event
    });

    const isLeft = !Object.is(stayOf(last), stayOf(state));
    if (isLeft) {
      const over = stay;
      stay = new AbortController();
      over.abort(new StateLeftError());
    }

    follow({
      last,
      state,
      event,
      signal: stay.signal
    });
  }

  // What is sent meanwhile joins the end of the line, which the loop then comes to. A follower that
  // throws keeps nobody else waiting: the rest have their turn before the sender hears of it.
  function takeAll() {
    const failures: unknown[] = [];
    let taken = 0;
    for (const event of waiting) {
      taken += 1;

      if (taken > MOST_EVENTS_IN_A_ROW) {
        throw new Error("The events of a state machine set each other off without end");
      }

      try {
        take(event);
      } catch (error) {
        failures.push(error);
      }
    }

    return failures;
  }

  return {
    get state() {
      return state;
    },
    /** Aborted once the machine leaves the stay it is in now. */
    get signal() {
      return stay.signal;
    },
    send(event: Event) {
      waiting.push(event);

      if (isBusy) {
        return;
      }

      isBusy = true;
      try {
        const [failure] = takeAll();
        if (failure !== undefined) {
          throw failure;
        }
      } finally {
        waiting = [];
        isBusy = false;
      }
    }
  };
}
