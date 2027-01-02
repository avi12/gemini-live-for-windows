// The one worker thread a screen capture link asks. `step` says what every event makes of it, and is the
// only place that does. A thread that ended is told apart by identity: its end can be heard after the
// next one has started.

export const LinkKind = {
  // No thread: the next request starts one
  IDLE: "idle",
  RUNNING: "running",
  // For good: no thread is started any more
  DISPOSED: "disposed"
} as const;

export type LinkState<Thread> =
  | { kind: typeof LinkKind.IDLE | typeof LinkKind.DISPOSED }
  | {
      kind: typeof LinkKind.RUNNING;
      thread: Thread;
    };

export const LinkEventKind = {
  STARTED: "started",
  // The thread exited, or was given up on
  ENDED: "ended",
  // Nothing was asked of the thread for a while: it is let go, and the next request starts another
  RESTED: "rested",
  DISPOSE: "dispose"
} as const;

export type LinkEvent<Thread> =
  | {
      kind: typeof LinkEventKind.STARTED | typeof LinkEventKind.ENDED | typeof LinkEventKind.RESTED;
      thread: Thread;
    }
  | { kind: typeof LinkEventKind.DISPOSE };

export function step<Thread>({ state, event }: { state: LinkState<Thread>; event: LinkEvent<Thread> }) {
  switch (event.kind) {
    case LinkEventKind.STARTED:
      return state.kind === LinkKind.IDLE
        ? {
            kind: LinkKind.RUNNING,
            thread: event.thread
          }
        : state;
    case LinkEventKind.ENDED:
    case LinkEventKind.RESTED: {
      const isCurrent = state.kind === LinkKind.RUNNING && state.thread === event.thread;
      return isCurrent ? { kind: LinkKind.IDLE } : state;
    }
    case LinkEventKind.DISPOSE:
      return { kind: LinkKind.DISPOSED };
  }
}
