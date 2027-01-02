import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createCaptureFeed } from "@/lib/capture/capture-feed.ts";
import { timerScheduler } from "@/lib/capture/capture-scheduler.ts";
import type { CaptureScheduler } from "@/lib/capture/capture-schema.ts";

const FRAMES_PER_SECOND = 60;
const MILLISECONDS_LATER = 1000;

describe("a preview that stops in the middle of its own tick", () => {
  // A display unplugged, or the graphics device lost: reading the frame throws, and the feed stops itself
  it("leaves no timer running", context => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const seen = {
      ticks: 0,
      errors: 0
    };
    const scheduler: CaptureScheduler = {
      repeat: ({ intervalMilliseconds, run }) =>
        timerScheduler.repeat({
          intervalMilliseconds,
          run() {
            seen.ticks++;
            run();
          }
        })
    };
    createCaptureFeed({
      displayId: "1",
      targetFramesPerSecond: FRAMES_PER_SECOND,
      size: {
        width: 4,
        height: 2
      },
      bridge: {
        openSource: () => ({
          readNextFrame() {
            throw new Error("the display is gone");
          },
          close: () => undefined
        })
      },
      scheduler,
      onFrame: () => assert.fail("there is no frame"),
      onError: () => seen.errors++
    });

    context.mock.timers.tick(MILLISECONDS_LATER);
    context.mock.timers.tick(MILLISECONDS_LATER);
    assert.equal(seen.errors, 1);
    assert.equal(seen.ticks, 1, "the stopped preview's timer still fires");
  });
});
