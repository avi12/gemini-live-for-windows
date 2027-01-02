import { keepSpeech } from "@/live/api/connection/kept-speech.ts";
import {
  CONNECTION_FAILED_REASON,
  DEFAULT_CLOSE_REASON,
  RECONNECT_FAILED_PREFIX,
  SETUP_REJECTED_PREFIX
} from "@/live/api/constants.ts";
import { closeReason } from "@/live/api/reasons.ts";
import type { LiveSocket } from "@/live/api/socket.ts";

// A Live session's connection as one state. `step` says what every event makes of it, and is the only
// place that does; what is sent, accepted and reported follows the state.

export const ConnectionKind = {
  NEW: "new",
  // Until the server accepts the setup: the first time, or to go on after a goAway
  CONNECTING: "connecting",
  // Gemini listens, and says nothing
  LIVE: "live",
  ANSWERING: "answering",
  // The server is about to close this socket, and the answer under way is heard to its end over it
  LEAVING: "leaving",
  // By the server or the network
  ENDED: "ended",
  // By the app
  DISPOSED: "disposed"
} as const;

const FIRST_ATTEMPT = 0;

interface Connecting {
  kind: typeof ConnectionKind.CONNECTING;
  // Counts the connections of a session: every one after the first goes on with the same conversation
  attempt: number;
  // Null until it is made
  socket: LiveSocket | null;
  // What the person says meanwhile, when it goes on with the same conversation
  kept: readonly Uint8Array[];
}

interface Accepted {
  kind: typeof ConnectionKind.LIVE | typeof ConnectionKind.ANSWERING | typeof ConnectionKind.LEAVING;
  attempt: number;
  socket: LiveSocket;
}

export type Connection =
  | { kind: typeof ConnectionKind.NEW }
  | Connecting
  | Accepted
  | {
      kind: typeof ConnectionKind.ENDED;
      reason: string;
    }
  | { kind: typeof ConnectionKind.DISPOSED };

export const ConnectionEventKind = {
  OPEN: "open",
  DISPOSE: "dispose",
  // The socket asked for is made
  DIALED: "dialed",
  SETUP_ACCEPTED: "setupAccepted",
  // The person says something, and no socket takes it
  UNHEARD: "unheard",
  // Gemini says something
  ANSWERING: "answering",
  // To its end, or interrupted
  ANSWER_OVER: "answerOver",
  // The server is about to close this socket, and takes the conversation on over another
  GO_AWAY: "goAway",
  // No socket, or an error on it
  FAILED: "failed",
  // Closed by the server, or of no more use after what it said
  CLOSED: "closed"
} as const;

type PlainEventKind = Exclude<
  (typeof ConnectionEventKind)[keyof typeof ConnectionEventKind],
  typeof ConnectionEventKind.DIALED | typeof ConnectionEventKind.UNHEARD | typeof ConnectionEventKind.CLOSED
>;

export type ConnectionEvent =
  | { kind: PlainEventKind }
  | {
      kind: typeof ConnectionEventKind.DIALED;
      socket: LiveSocket;
    }
  | {
      kind: typeof ConnectionEventKind.UNHEARD;
      pcm16: Uint8Array;
    }
  | {
      kind: typeof ConnectionEventKind.CLOSED;
      reason: string;
    };

const DISPOSED: Connection = { kind: ConnectionKind.DISPOSED };

/** The socket in use; null when there is none. */
export function socketOf(connection: Connection) {
  return "socket" in connection ? connection.socket : null;
}

/** The socket Gemini listens on; null while a word to it would be lost. */
export function listeningSocket(connection: Connection) {
  switch (connection.kind) {
    case ConnectionKind.LIVE:
    case ConnectionKind.ANSWERING:
    case ConnectionKind.LEAVING:
      return connection.socket;
    default:
      return null;
  }
}

/** Which connection of the session is under way; null when none is. */
export function attemptOf(connection: Connection) {
  return "attempt" in connection ? connection.attempt : null;
}

/** Whether this connection goes on with what was said over another. */
export function isResuming(connection: Connection) {
  const attempt = attemptOf(connection);
  return attempt !== null && attempt > FIRST_ATTEMPT;
}

export function isAnswering({ kind }: Connection) {
  return kind === ConnectionKind.ANSWERING || kind === ConnectionKind.LEAVING;
}

function connecting(attempt: number) {
  const next: Connection = {
    kind: ConnectionKind.CONNECTING,
    attempt,
    socket: null,
    kept: []
  };
  return next;
}

function become({ state, kind }: { state: Accepted; kind: Accepted["kind"] }) {
  const next: Connection = {
    ...state,
    kind
  };
  return state.kind === kind ? state : next;
}

function ended(reason: string) {
  const next: Connection = {
    kind: ConnectionKind.ENDED,
    reason
  };
  return next;
}

function keeping({ state, pcm16 }: { state: Connecting; pcm16: Uint8Array }) {
  const kept = keepSpeech({
    kept: state.kept,
    pcm16
  });
  const next: Connection = {
    ...state,
    kept
  };
  return kept === state.kept ? state : next;
}

function stepConnecting({ state, event }: { state: Connecting; event: ConnectionEvent }) {
  const { attempt, socket } = state;
  const prefix = isResuming(state) ? RECONNECT_FAILED_PREFIX : "";
  switch (event.kind) {
    case ConnectionEventKind.DIALED: {
      const next: Connection = {
        ...state,
        socket: event.socket
      };
      return socket === null ? next : state;
    }
    case ConnectionEventKind.SETUP_ACCEPTED: {
      if (socket === null) {
        return state;
      }

      const next: Connection = {
        kind: ConnectionKind.LIVE,
        attempt,
        socket
      };
      return next;
    }
    // Before a conversation has begun there is none that it belongs to
    case ConnectionEventKind.UNHEARD:
      return isResuming(state)
        ? keeping({
            state,
            pcm16: event.pcm16
          })
        : state;
    case ConnectionEventKind.FAILED:
      return ended(`${prefix}${CONNECTION_FAILED_REASON}`);
    case ConnectionEventKind.CLOSED:
      return ended(`${prefix}${SETUP_REJECTED_PREFIX}${closeReason(event.reason)}`);
    default:
      return state;
  }
}

function stepAccepted({ state, event }: { state: Accepted; event: ConnectionEvent }) {
  const isQuiet = state.kind === ConnectionKind.LIVE;
  const isLeaving = state.kind === ConnectionKind.LEAVING;
  const takenOver = connecting(state.attempt + 1);
  function becoming(kind: Accepted["kind"]) {
    return become({
      state,
      kind
    });
  }

  switch (event.kind) {
    case ConnectionEventKind.ANSWERING:
      return isQuiet ? becoming(ConnectionKind.ANSWERING) : state;
    case ConnectionEventKind.ANSWER_OVER:
      return isLeaving ? takenOver : becoming(ConnectionKind.LIVE);
    // "The server sends a GoAway message before a planned disconnect. This message includes timeLeft,
    // indicating the remaining time so you can wrap up or open a new session": an answer under way is
    // heard to its end first, and the server closing the socket is what ends the wait for it.
    // https://ai.google.dev/gemini-api/docs/live-session#goaway-message, which moved to
    // https://aistudio.google.com/docs/live-api/session-management#goaway-message
    case ConnectionEventKind.GO_AWAY:
      return isQuiet ? takenOver : becoming(ConnectionKind.LEAVING);
    case ConnectionEventKind.CLOSED:
      return isLeaving ? takenOver : ended(closeReason(event.reason));
    // An error in the middle of a conversation is followed by the close, which says why
    default:
      return state;
  }
}

export function step({ state, event }: { state: Connection; event: ConnectionEvent }) {
  // Nothing brings it back
  if (event.kind === ConnectionEventKind.DISPOSE) {
    return DISPOSED;
  }

  switch (state.kind) {
    case ConnectionKind.NEW:
      return event.kind === ConnectionEventKind.OPEN ? connecting(FIRST_ATTEMPT) : state;
    case ConnectionKind.CONNECTING:
      return stepConnecting({
        state,
        event
      });
    case ConnectionKind.LIVE:
    case ConnectionKind.ANSWERING:
    case ConnectionKind.LEAVING:
      return stepAccepted({
        state,
        event
      });
    default:
      return state;
  }
}

/** What the person said while nobody listened, in order, at the moment that Gemini does again. */
export function speechToHandOver({ last, state }: { last: Connection; state: Connection }) {
  const isNowHeard = last.kind === ConnectionKind.CONNECTING && listeningSocket(state) !== null;
  return isNowHeard ? last.kept : [];
}

/** Why `open` fails on a session in this state; null while it may still succeed, or has. */
export function openFailure(connection: Connection) {
  if (connection.kind === ConnectionKind.DISPOSED) {
    return DEFAULT_CLOSE_REASON;
  }

  return connection.kind === ConnectionKind.ENDED ? connection.reason : null;
}
