import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isShowMoving, nextShowPhase, ShowEvent, ShowPhase } from "@/ui/window/show/show-phase.ts";

// Every phase with every event on it: the pill starts hidden, and each phase can be reached from there
const EVENTS = Object.values(ShowEvent);
const STEPS = Object.values(ShowPhase).flatMap(phase =>
  EVENTS.map(event => ({
    phase,
    event,
    next: nextShowPhase({
      phase,
      event
    })
  }))
);

function run(events: ShowEvent[]) {
  let phase: ShowPhase = ShowPhase.HIDDEN;
  for (const event of events) {
    phase = nextShowPhase({
      phase,
      event
    });
  }

  return phase;
}

// On its way up or there already
function isComingOrShown(phase: ShowPhase) {
  return phase === ShowPhase.RISING || phase === ShowPhase.RESTING;
}

describe("the pill's show and hide", () => {
  it("is wanted after a show and not after a hide, whatever it was doing", () => {
    for (const { event, next, phase } of STEPS) {
      if (event === ShowEvent.SETTLED) {
        continue;
      }

      assert.equal(isComingOrShown(next), event === ShowEvent.SHOW, `${phase} + ${event}`);
    }
  });

  it("never stays half way: a motion that is over leaves the pill at rest, up or gone as it was heading", () => {
    for (const { event, next, phase } of STEPS) {
      if (event !== ShowEvent.SETTLED) {
        continue;
      }

      assert.equal(isShowMoving(next), false, phase);
      assert.equal(isComingOrShown(next), isComingOrShown(phase), phase);
    }
  });

  it("plays a motion for every change between shown and gone, and only for those", () => {
    for (const { event, next, phase } of STEPS) {
      const isTurned = isComingOrShown(next) !== isComingOrShown(phase);
      const isMotionStarted = next !== phase && isShowMoving(next);
      assert.equal(isMotionStarted, isTurned, `${phase} + ${event}`);
    }
  });

  it("hides the window only once the sink is over", () => {
    assert.equal(run([ShowEvent.SHOW, ShowEvent.SETTLED, ShowEvent.HIDE]), ShowPhase.SINKING);
    assert.equal(run([ShowEvent.SHOW, ShowEvent.SETTLED, ShowEvent.HIDE, ShowEvent.SETTLED]), ShowPhase.HIDDEN);
  });

  it("comes back up when it is shown again on its way down", () => {
    assert.equal(run([ShowEvent.SHOW, ShowEvent.HIDE, ShowEvent.SHOW]), ShowPhase.RISING);
  });

  it("changes nothing when it is told the same again, as each dock does", () => {
    assert.equal(run([ShowEvent.SHOW, ShowEvent.SHOW]), ShowPhase.RISING);
    assert.equal(run([ShowEvent.SHOW, ShowEvent.SETTLED, ShowEvent.SHOW]), ShowPhase.RESTING);
    assert.equal(run([ShowEvent.HIDE]), ShowPhase.HIDDEN);
  });
});
