import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { canTake, RequestEvent, RequestPhase, step } from "./request-phase.ts";

// Every phase that any events can lead to, with every event on each. A request is taken only where the
// triggers may take one.

const { states, steps } = walkStates<RequestPhase, RequestEvent>({
  starts: [RequestPhase.QUIET],
  moves: Object.values(RequestEvent),
  next({ state, move }) {
    const isRefused = move === RequestEvent.TAKEN && !canTake(state);
    return isRefused
      ? state
      : step({
          phase: state,
          event: move
        });
  }
});

describe("the phase of a request", () => {
  it("reaches every phase", () => {
    assert.deepEqual(new Set(states), new Set(Object.values(RequestPhase)));
  });

  it("is over for good once the conversation is, and only then", () => {
    for (const { state, move, next } of steps) {
      const hasEnded = state === RequestPhase.OVER || move === RequestEvent.END;
      assert.equal(next === RequestPhase.OVER, hasEnded);
    }
  });

  it("works on one request at a time: nothing said meanwhile interrupts it or starts another", () => {
    assert.equal(canTake(RequestPhase.WORKING), false);
    for (const { move, next } of steps.filter(({ state }) => state === RequestPhase.WORKING)) {
      const isDone = move === RequestEvent.ANSWERED || move === RequestEvent.END;
      assert.equal(next === RequestPhase.WORKING, !isDone);
    }
  });

  it("looks at whatever was said, at once or after the request at hand", () => {
    for (const { state, move, next } of steps) {
      const isOver = state === RequestPhase.OVER;
      const isWorking = state === RequestPhase.WORKING;
      const isDue = isWorking ? move === RequestEvent.ANSWERED : move === RequestEvent.HEARD;
      if (isDue && !isOver) {
        assert.equal(next, RequestPhase.SETTLING);
      }
    }
  });
});
