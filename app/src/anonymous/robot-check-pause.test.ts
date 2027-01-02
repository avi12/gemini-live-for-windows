import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { isPausedForRobotCheck, pauseForRobotCheck, resetRobotCheckPause } from "@/anonymous/robot-check-pause.ts";

const START = 1_000_000;
const HOUR_MS = 60 * 60 * 1000;

describe("robot check pause", () => {
  afterEach(resetRobotCheckPause);

  it("is not paused until a robot check is seen", () => {
    assert.equal(isPausedForRobotCheck(START), false);
  });

  it("holds for hours after one, then lets a request through", () => {
    pauseForRobotCheck(START);
    assert.equal(isPausedForRobotCheck(START + HOUR_MS), true);
    assert.equal(isPausedForRobotCheck(START + 4 * HOUR_MS), false);
  });
});
