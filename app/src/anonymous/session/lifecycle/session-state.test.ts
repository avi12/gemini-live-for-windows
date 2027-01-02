import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { DownlinkKind } from "@/anonymous/session/downlink-events.ts";
import {
  connectionOf,
  hasLeftover,
  isReplying,
  isUnderway,
  type SessionEvent,
  SessionEventKind,
  SessionKind,
  type SessionState,
  step
} from "@/anonymous/session/lifecycle/session-state.ts";
import { walkStates } from "@/lib/state-walk.ts";

// Every state that any run of events can lead to, with every event on each. Connections are names here:
// two are enough, since only the one in use and one that was left are ever told apart.

const CONNECTIONS = ["first", "second"] as const;
type Name = (typeof CONNECTIONS)[number];
type State = SessionState<Name>;

const FAILURES = Object.values(AnonymousFailure).map(failure => new AnonymousError(failure));
const SAID = [
  DownlinkKind.STARTED,
  DownlinkKind.USER_TEXT,
  DownlinkKind.MODEL_TEXT,
  DownlinkKind.GENERATION,
  DownlinkKind.COMPLETE,
  DownlinkKind.INTERRUPTED
];
// One after the connection that answered, one with the page read afresh, and then it is over
const MOST_LOSSES = 3;

// What a fresh connection would be: any but the one in use
function spareOf(state: State) {
  return connectionOf(state) === "first" ? "second" : "first";
}

const MOVES: ((next: Name) => SessionEvent<Name>)[] = [
  next => ({
    kind: SessionEventKind.CONNECT,
    next
  }),
  next => ({
    kind: SessionEventKind.CONTINUE,
    next
  }),
  () => ({ kind: SessionEventKind.DISPOSE }),
  ...CONNECTIONS.flatMap(connection => [
    ...SAID.map(said => () => ({
      kind: SessionEventKind.HEARD,
      connection,
      said
    })),
    ...FAILURES.map(failure => (next: Name) => ({
      kind: SessionEventKind.LOST,
      connection,
      failure,
      next
    }))
  ])
];

const STARTS: State[] = [{ kind: SessionKind.NEW }];
const walk = walkStates({
  starts: STARTS,
  moves: MOVES,
  next: ({ state, move }) =>
    step({
      state,
      event: move(spareOf(state))
    })
});
const STEPS = walk.steps.map(({ state, move, next }) => ({
  state,
  next,
  event: move(spareOf(state))
}));

// What the loss of the connection in use can lead to, whatever it was lost to
function lose(state: State) {
  const connection = connectionOf(state);
  if (!connection) {
    return [];
  }

  return FAILURES.map(failure =>
    step<Name>({
      state,
      event: {
        kind: SessionEventKind.LOST,
        connection,
        failure,
        next: spareOf(state)
      }
    })
  );
}

describe("a conversation's life, from every state with every event", () => {
  it("reaches every kind of state", () => {
    assert.deepEqual([...new Set(walk.states.map(({ kind }) => kind))].sort(), Object.values(SessionKind).sort());
  });

  it("gives a connection that was left no say", () => {
    for (const { state, event, next } of STEPS) {
      const isLeft = "connection" in event && event.connection !== connectionOf(state);
      if (isLeft) {
        assert.equal(next, state, JSON.stringify(event));
      }
    }
  });

  it("is open once its connection says anything, and stays on that connection", () => {
    for (const { state, event, next } of STEPS) {
      const isHeard = event.kind === SessionEventKind.HEARD && event.connection === connectionOf(state);
      if (isHeard) {
        assert.equal(next.kind, SessionKind.OPEN);
        assert.equal(connectionOf(next), event.connection);
      }
    }
  });

  it("keeps the mic from the first answer to the end", () => {
    for (const { state, event, next } of STEPS) {
      if (isUnderway(state)) {
        assert.ok(isUnderway(next) || next.kind === SessionKind.ENDED, JSON.stringify(event));
      }
    }
  });

  it("asks Google nothing more after a robot check or a sign-in wall", () => {
    const walls = new Set<AnonymousFailure>([AnonymousFailure.ROBOT_CHECK, AnonymousFailure.SIGN_IN_REQUIRED]);
    for (const { state, event, next } of STEPS) {
      const isWall =
        event.kind === SessionEventKind.LOST &&
        event.connection === connectionOf(state) &&
        walls.has(event.failure.failure);
      if (isWall) {
        assert.deepEqual(next, {
          kind: SessionKind.ENDED,
          failure: event.failure
        });
      }
    }
  });

  it("never connects again and again when nothing answers", () => {
    let states = walk.states;
    for (let i = 0; i < MOST_LOSSES; i += 1) {
      states = states.flatMap(lose);
    }

    assert.ok(states.length > 0);
    assert.ok(states.every(({ kind }) => kind === SessionKind.ENDED));
  });

  it("has a reply left over only from a connection before", () => {
    for (const { state, event, next } of STEPS) {
      const isNewlyLeft = hasLeftover(next) && !hasLeftover(state);
      if (isNewlyLeft) {
        assert.equal(state.kind, SessionKind.OPEN);
        assert.notEqual(connectionOf(next), connectionOf(state), JSON.stringify(event));
      }
    }
  });

  it("is in a reply from its first words to its end, whatever the user says meanwhile", () => {
    const ends = new Set<DownlinkKind>([DownlinkKind.COMPLETE, DownlinkKind.INTERRUPTED]);
    for (const { state, event, next } of STEPS) {
      const isMoved = connectionOf(next) !== connectionOf(state);
      if (isMoved) {
        assert.equal(isReplying(next), false, JSON.stringify(event));
        continue;
      }

      const isHeard = event.kind === SessionEventKind.HEARD && event.connection === connectionOf(state);
      const hasWords = isHeard && event.said === DownlinkKind.MODEL_TEXT;
      const isOver = isHeard && ends.has(event.said);
      assert.equal(isReplying(next), hasWords || (isReplying(state) && !isOver), JSON.stringify(event));
    }
  });

  it("can be ended from anywhere, and only once", () => {
    for (const { state, event, next } of STEPS) {
      if (event.kind === SessionEventKind.DISPOSE) {
        assert.equal(next.kind, SessionKind.ENDED);
      }

      if (state.kind === SessionKind.ENDED) {
        assert.equal(next, state);
      }
    }
  });
});
