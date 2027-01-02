import { type AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { DownlinkKind } from "@/anonymous/session/downlink-events.ts";

// A conversation's life as one state. `step` says what every event makes of it, and is the only place
// that does; the connections, the player and the listeners follow it. A connection is told apart by
// identity, so one that was left behind has no say any more.

export const SessionKind = {
  // Nothing is asked of Google yet
  NEW: "new",
  // The first connection is being set up
  OPENING: "opening",
  OPEN: "open",
  // The next connection is being set up unheard: the reply plays on, and the mic is kept for it
  RECONNECTING: "reconnecting",
  ENDED: "ended"
} as const;

export interface ConnectingState<Connection> {
  kind: typeof SessionKind.OPENING | typeof SessionKind.RECONNECTING;
  connection: Connection;
  // What the connection before it was lost to; undefined when it is the first, or took over unasked
  cause: AnonymousError | undefined;
}

interface OpenState<Connection> {
  kind: typeof SessionKind.OPEN;
  connection: Connection;
  // It wrote down what the person said, or answered. One that did neither is not worth another
  hasWorked: boolean;
  // Some of a reply's words came, and neither its end nor a barge-in
  isReplying: boolean;
  // The speaker may still hold a reply of the connection before
  hasLeftover: boolean;
}

export type SessionState<Connection> =
  | { kind: typeof SessionKind.NEW }
  | ConnectingState<Connection>
  | OpenState<Connection>
  | {
      kind: typeof SessionKind.ENDED;
      // Undefined when it was ended from here
      failure: AnonymousError | undefined;
    };

export const SessionEventKind = {
  // All is ready for the first connection
  CONNECT: "connect",
  // The server says something on a connection
  HEARD: "heard",
  // A connection could not be set up, or is over by itself
  LOST: "lost",
  // Another connection takes over, to go on in a conversation that something else added to
  CONTINUE: "continue",
  DISPOSE: "dispose"
} as const;

// `next` is a connection nobody has opened yet, for the state to move to if it needs one
export type SessionEvent<Connection> =
  | {
      kind: typeof SessionEventKind.CONNECT;
      next: Connection;
    }
  | {
      kind: typeof SessionEventKind.CONTINUE;
      next: Connection;
    }
  | {
      kind: typeof SessionEventKind.HEARD;
      connection: Connection;
      said: DownlinkKind;
    }
  | {
      kind: typeof SessionEventKind.LOST;
      connection: Connection;
      failure: AnonymousError;
      next: Connection;
    }
  | { kind: typeof SessionEventKind.DISPOSE };

// Failures a fresh read of the page may cure (a stale server token); a robot check or a sign-in
// wall will not be cured by asking again
const RETRYABLE = new Set<AnonymousFailure>([AnonymousFailure.SETUP_REJECTED, AnonymousFailure.UNEXPECTED_RESPONSE]);

// How the server drops a conversation that was going well. With no account it does so after nearly
// every reply, when it fails to save the finished turn (error 1100, docs/live-transcript-wire.md)
const RECONNECTABLE = new Set<AnonymousFailure>([
  AnonymousFailure.SESSION_ERROR,
  AnonymousFailure.SESSION_CLOSED,
  AnonymousFailure.SEND_REFUSED,
  // The line itself dropped; with no network left, connecting again fails and says so
  AnonymousFailure.UNREACHABLE
]);

// What the server says first when somebody speaks anew
const NEW_TURN = new Set<DownlinkKind>([DownlinkKind.USER_TEXT, DownlinkKind.GENERATION]);

const REPLY_END = new Set<DownlinkKind>([DownlinkKind.COMPLETE, DownlinkKind.INTERRUPTED]);

export function isConnecting<Connection>(state: SessionState<Connection>): state is ConnectingState<Connection> {
  return state.kind === SessionKind.OPENING || state.kind === SessionKind.RECONNECTING;
}

// The conversation goes on, whichever connection carries it: the mic is taken and a sample can be said
export function isUnderway<Connection>(
  state: SessionState<Connection>
): state is ConnectingState<Connection> | OpenState<Connection> {
  return state.kind === SessionKind.OPEN || state.kind === SessionKind.RECONNECTING;
}

function hasConnection<Connection>(
  state: SessionState<Connection>
): state is ConnectingState<Connection> | OpenState<Connection> {
  return isConnecting(state) || state.kind === SessionKind.OPEN;
}

export function connectionOf<Connection>(state: SessionState<Connection>) {
  return hasConnection(state) ? state.connection : undefined;
}

export function hasLeftover<Connection>(state: SessionState<Connection>) {
  return state.kind === SessionKind.OPEN ? state.hasLeftover : state.kind === SessionKind.RECONNECTING;
}

// Gemini is in the middle of a reply: its next words go on with it
export function isReplying<Connection>(state: SessionState<Connection>) {
  return state.kind === SessionKind.OPEN && state.isReplying;
}

// The setup is tried once more, with the page read afresh; never a loop
export function isSecondTry<Connection>({ cause }: ConnectingState<Connection>) {
  return cause !== undefined && RETRYABLE.has(cause.failure);
}

function connecting<Connection>(next: ConnectingState<Connection>) {
  return next;
}

// Whatever the server says, the connection is open
function hear<Connection>({
  state,
  said
}: {
  state: ConnectingState<Connection> | OpenState<Connection>;
  said: DownlinkKind;
}) {
  const hadWorked = state.kind === SessionKind.OPEN && state.hasWorked;
  const hasWords = said === DownlinkKind.MODEL_TEXT;
  return {
    kind: SessionKind.OPEN,
    connection: state.connection,
    hasWorked: hadWorked || hasWords || said === DownlinkKind.USER_TEXT,
    isReplying: hasWords || (isReplying(state) && !REPLY_END.has(said)),
    hasLeftover: hasLeftover(state) && !NEW_TURN.has(said)
  };
}

function lose<Connection>({
  state,
  failure,
  next
}: {
  state: ConnectingState<Connection> | OpenState<Connection>;
  failure: AnonymousError;
  next: Connection;
}) {
  const isSetup = isConnecting(state);
  const canGoOn = isSetup
    ? RETRYABLE.has(failure.failure) && !isSecondTry(state)
    : state.hasWorked && RECONNECTABLE.has(failure.failure);
  if (!canGoOn) {
    return {
      kind: SessionKind.ENDED,
      failure
    };
  }

  return connecting({
    kind: isSetup ? state.kind : SessionKind.RECONNECTING,
    connection: next,
    cause: failure
  });
}

export function step<Connection>({
  state,
  event
}: {
  state: SessionState<Connection>;
  event: SessionEvent<Connection>;
}) {
  if (event.kind === SessionEventKind.DISPOSE) {
    return state.kind === SessionKind.ENDED
      ? state
      : {
          kind: SessionKind.ENDED,
          failure: undefined
        };
  }

  if (event.kind === SessionEventKind.CONNECT) {
    return state.kind === SessionKind.NEW
      ? connecting({
          kind: SessionKind.OPENING,
          connection: event.next,
          cause: undefined
        })
      : state;
  }

  if (!hasConnection(state)) {
    return state;
  }

  if (event.kind === SessionEventKind.CONTINUE) {
    return connecting({
      kind: state.kind === SessionKind.OPENING ? state.kind : SessionKind.RECONNECTING,
      connection: event.next,
      cause: undefined
    });
  }

  if (event.connection !== state.connection) {
    return state;
  }

  return event.kind === SessionEventKind.HEARD
    ? hear({
        state,
        said: event.said
      })
    : lose({
        state,
        failure: event.failure,
        next: event.next
      });
}
