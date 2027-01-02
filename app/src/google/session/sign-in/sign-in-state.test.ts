import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { type SignInEvent, SignInEventKind, SignInKind, type SignInState, step, windowOf } from "./sign-in-state.ts";

// Every state that any events can lead to, with every event on each

function fakeWindow() {
  return {
    bringToFront: () => undefined,
    close: () => undefined
  };
}

const WINDOWS = [fakeWindow(), fakeWindow()];
const ACCOUNT = {
  name: "Avi Example",
  pictureUri: null
};

const EVENTS: SignInEvent[] = [
  { kind: SignInEventKind.OPEN },
  { kind: SignInEventKind.CANCEL },
  ...WINDOWS.flatMap(window => [
    {
      kind: SignInEventKind.SHOWN,
      window
    },
    {
      kind: SignInEventKind.SIGNED_IN,
      window,
      cookies: []
    },
    {
      kind: SignInEventKind.NAMED,
      window,
      account: ACCOUNT
    },
    {
      kind: SignInEventKind.WINDOW_CLOSED,
      window
    }
  ])
];

const { states, steps } = walkStates<SignInState, SignInEvent>({
  starts: [{ kind: SignInKind.CLOSED }],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    }).state,
  nameOf: state => `${state.kind} ${WINDOWS.findIndex(window => window === windowOf(state))}`
});

const RESULTS = steps.map(({ state, move, next }) => ({
  state,
  move,
  next,
  finished: step({
    state,
    event: move
  }).finished
}));

describe("the sign-in window", () => {
  it("reaches every kind of state", () => {
    assert.deepEqual(new Set(states.map(({ kind }) => kind)), new Set(Object.values(SignInKind)));
  });

  it("is asked for only while there is none, so a second press never opens another", () => {
    for (const { state, next } of steps) {
      const isAskedFor = next.kind === SignInKind.OPENING && state.kind !== SignInKind.OPENING;
      if (isAskedFor) {
        assert.equal(state.kind, SignInKind.CLOSED);
      }
    }
  });

  it("takes a window only while one is on its way, and never changes one for another", () => {
    for (const { state, next } of steps) {
      const isChanged = windowOf(next) !== windowOf(state);
      if (isChanged) {
        assert.ok(windowOf(next) === undefined || state.kind === SignInKind.OPENING);
      }
    }
  });

  it("passes over what a window says that is not on show", () => {
    for (const { state, move, next, finished } of RESULTS) {
      const isStale = "window" in move && move.kind !== SignInEventKind.SHOWN && move.window !== windowOf(state);
      if (isStale) {
        assert.equal(next, state);
        assert.equal(finished, null);
      }
    }
  });

  it("hands on a sign-in once, and never one that was cancelled", () => {
    for (const { state, move, next, finished } of RESULTS) {
      const isOver = state.kind === SignInKind.NAMING && next.kind === SignInKind.CLOSED;
      assert.equal(finished !== null, isOver && move.kind !== SignInEventKind.CANCEL);
    }
  });

  it("is over from every state when it is cancelled", () => {
    for (const { move, next } of steps) {
      if (move.kind === SignInEventKind.CANCEL) {
        assert.equal(next.kind, SignInKind.CLOSED);
      }
    }
  });
});
