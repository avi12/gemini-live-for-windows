import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";
import {
  attemptOf,
  type Connection,
  type ConnectionEvent,
  ConnectionEventKind,
  ConnectionKind,
  isAnswering,
  isResuming,
  listeningSocket,
  openFailure,
  socketOf,
  speechToHandOver,
  step
} from "@/live/api/connection/connection-state.ts";
import { MAX_KEPT_SPEECH_BYTES } from "@/live/api/connection/kept-speech.ts";
import { RECONNECT_FAILED_PREFIX, SETUP_REJECTED_PREFIX } from "@/live/api/constants.ts";
import { createFakeNetwork } from "@/live/fakes.ts";

// Every state that any events can lead to, with every event on each

const REASON = "Quota exceeded";

const network = createFakeNetwork();
const SOCKETS = [network.connect("first"), network.connect("second")];

const CLOSED: ConnectionEvent = {
  kind: ConnectionEventKind.CLOSED,
  reason: REASON
};

// Long enough that no more than two are ever kept, so the walk comes to an end
const WORDS = new Uint8Array(MAX_KEPT_SPEECH_BYTES / 2).fill(1);

const EVENTS: ConnectionEvent[] = [
  {
    kind: ConnectionEventKind.UNHEARD,
    pcm16: WORDS
  },
  { kind: ConnectionEventKind.OPEN },
  { kind: ConnectionEventKind.DISPOSE },
  { kind: ConnectionEventKind.SETUP_ACCEPTED },
  { kind: ConnectionEventKind.ANSWERING },
  { kind: ConnectionEventKind.ANSWER_OVER },
  { kind: ConnectionEventKind.GO_AWAY },
  { kind: ConnectionEventKind.FAILED },
  CLOSED,
  ...SOCKETS.map(socket => ({
    kind: ConnectionEventKind.DIALED,
    socket
  }))
];

const { states, steps } = walkStates<Connection, ConnectionEvent>({
  starts: [{ kind: ConnectionKind.NEW }],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    }),
  // The attempts are counted without end, and only whether it is the first tells them apart
  nameOf: state =>
    JSON.stringify({
      ...state,
      attempt: isResuming(state),
      socket: SOCKETS.findIndex(socket => socket === socketOf(state)),
      kept: keptIn(state).length
    })
});

const accepted = states.filter(state => listeningSocket(state) !== null);

function keptIn(state: Connection) {
  return state.kind === ConnectionKind.CONNECTING ? state.kept : [];
}

function isOver({ kind }: Connection) {
  return kind === ConnectionKind.ENDED || kind === ConnectionKind.DISPOSED;
}

function after({ state, events }: { state: Connection; events: ConnectionEvent[] }) {
  let next = state;
  for (const event of events) {
    next = step({
      state: next,
      event
    });
  }

  return next;
}

describe("the connection of a Live session", () => {
  it("reaches every kind of state", () => {
    assert.deepEqual(new Set(states.map(({ kind }) => kind)), new Set(Object.values(ConnectionKind)));
  });

  it("is the same state after an event that means nothing to it", () => {
    const ownCases: ConnectionEvent["kind"][] = [ConnectionEventKind.DIALED, ConnectionEventKind.UNHEARD];
    for (const { state, move, next } of steps) {
      const isSameKind = next.kind === state.kind && !ownCases.includes(move.kind);
      if (isSameKind) {
        assert.equal(next, state);
      }
    }
  });

  it("keeps what nobody hears only while it goes on with a conversation over another socket", () => {
    for (const { state, next } of steps.filter(({ move }) => move.kind === ConnectionEventKind.UNHEARD)) {
      const isTakingOver = state.kind === ConnectionKind.CONNECTING && isResuming(state);
      if (isTakingOver) {
        assert.equal(keptIn(next).at(-1), WORDS);
        assert.equal(socketOf(next), socketOf(state));
      } else {
        assert.equal(next, state);
      }
    }
  });

  it("hands over what it kept as the server accepts the setup, and at no other time", () => {
    for (const { state, move, next } of steps) {
      const isAccepted = move.kind === ConnectionEventKind.SETUP_ACCEPTED && socketOf(state) !== null;
      assert.deepEqual(
        speechToHandOver({
          last: state,
          state: next
        }),
        isAccepted ? keptIn(state) : []
      );
    }
  });

  it("is heard by Gemini only on a socket whose setup was accepted", () => {
    for (const { state, move, next } of steps) {
      const isNowHeard = listeningSocket(next) !== null && listeningSocket(state) === null;
      if (isNowHeard) {
        assert.equal(state.kind, ConnectionKind.CONNECTING);
        assert.equal(move.kind, ConnectionEventKind.SETUP_ACCEPTED);
        assert.equal(socketOf(next), socketOf(state));
      }
    }
  });

  it("keeps its socket for as long as the connection is the same one", () => {
    for (const { state, next } of steps) {
      const isKept = socketOf(state) !== null && attemptOf(next) === attemptOf(state);
      if (isKept) {
        assert.equal(socketOf(next), socketOf(state));
      }
    }
  });

  it("connects again only out of a conversation, and then to go on with it", () => {
    for (const { state, next } of steps) {
      const isDialing = next.kind === ConnectionKind.CONNECTING && next.kind !== state.kind;
      if (isDialing) {
        const isGoingOn = listeningSocket(state) !== null;
        assert.equal(next.socket, null);
        assert.equal(isResuming(next), isGoingOn);
        assert.ok(isGoingOn || state.kind === ConnectionKind.NEW);
      }
    }
  });

  it("is not done with a socket that an answer still comes down by a goAway", () => {
    for (const { state, move, next } of steps) {
      const isToldToLeave = isAnswering(state) && move.kind === ConnectionEventKind.GO_AWAY;
      if (isToldToLeave) {
        assert.equal(next.kind, ConnectionKind.LEAVING);
        assert.equal(socketOf(next), socketOf(state));
      }
    }
  });

  it("goes on over another socket after a goAway, once the answer is over or the server closes this one", () => {
    for (const state of accepted) {
      for (const end of [{ kind: ConnectionEventKind.ANSWER_OVER }, CLOSED]) {
        const next = after({
          state,
          events: [{ kind: ConnectionEventKind.ANSWERING }, { kind: ConnectionEventKind.GO_AWAY }, end]
        });
        assert.equal(next.kind, ConnectionKind.CONNECTING);
        assert.notEqual(attemptOf(next), attemptOf(state));
      }
    }
  });

  it("stays over once it is, and lets go of its socket", () => {
    for (const { state, next } of steps.filter(({ state: from }) => isOver(from))) {
      assert.ok(isOver(next));
      assert.equal(socketOf(state), null);
      assert.notEqual(openFailure(state), null);
    }
  });

  it("is let go by the app from any state, for good", () => {
    for (const { state, move, next } of steps) {
      const isLetGo = state.kind === ConnectionKind.DISPOSED || move.kind === ConnectionEventKind.DISPOSE;
      assert.equal(next.kind === ConnectionKind.DISPOSED, isLetGo);
    }
  });

  it("says in its reason how far it had come", () => {
    for (const { state, move, next } of steps) {
      const isNowEnded = next !== state && next.kind === ConnectionKind.ENDED;
      const isClosed = isNowEnded && move.kind === ConnectionEventKind.CLOSED;
      if (!isClosed) {
        continue;
      }

      const isConnecting = state.kind === ConnectionKind.CONNECTING;
      assert.ok(next.reason.endsWith(REASON));
      assert.equal(next.reason.includes(SETUP_REJECTED_PREFIX), isConnecting);
      assert.equal(next.reason.startsWith(RECONNECT_FAILED_PREFIX), isConnecting && isResuming(state));
    }
  });
});
