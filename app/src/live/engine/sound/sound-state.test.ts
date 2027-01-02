import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { SoundEventKind, SoundKind, step } from "./sound-state.ts";

// Every state that any events can lead to, with every event on each

const { states: STATES, steps: STEPS } = walkStates<SoundKind, SoundEventKind>({
  starts: [SoundKind.GOING],
  moves: Object.values(SoundEventKind),
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

describe("a conversation's sound, from every state with every event", () => {
  it("reaches every state", () => {
    assert.deepEqual(STATES.toSorted(), Object.values(SoundKind).toSorted());
  });

  it("is asked for again only when it was going until it broke off", () => {
    for (const { state, move, next } of STEPS) {
      const isAsked = next === SoundKind.REOPENING && state !== SoundKind.REOPENING;
      assert.equal(isAsked, state === SoundKind.GOING && move === SoundEventKind.BROKE);
    }
  });

  it("is lost only once it was asked for again", () => {
    for (const { state, next } of STEPS) {
      const isLost = next === SoundKind.LOST && state !== SoundKind.LOST;
      if (isLost) {
        assert.equal(state, SoundKind.REOPENING);
      }
    }
  });

  it("opens nothing once it is lost or the conversation is over", () => {
    for (const { state, next } of STEPS) {
      const isOver = state === SoundKind.LOST || state === SoundKind.STOPPED;
      const isKept = next === SoundKind.GOING || next === SoundKind.REOPENING;
      assert.equal(isOver && isKept, false);
    }
  });

  it("can be stopped from everywhere, for good", () => {
    for (const { state, move, next } of STEPS) {
      const isToStop = move === SoundEventKind.STOP || state === SoundKind.STOPPED;
      assert.equal(next === SoundKind.STOPPED, isToStop);
    }
  });
});
