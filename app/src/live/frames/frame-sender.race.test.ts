import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";
import { TEST_MONITOR } from "@/live/fakes.ts";
import type { ScreenTarget } from "@/live/ports.ts";

import { createFrameSender } from "./frame-sender.ts";

const LEFT_DISPLAY = Uint8Array.of(1);
const OTHER_MONITOR = {
  ...TEST_MONITOR,
  deviceName: "DISPLAY2",
  index: 2
};
const REGION = {
  x: 10,
  y: 10,
  width: 100,
  height: 100
};

// A sender whose grab of the whole first display is under way, answered by hand
function grabbing() {
  const sent: Uint8Array[] = [];
  const targets: ScreenTarget[] = [];
  const grab = Promise.withResolvers<Uint8Array>();
  const frames = createFrameSender({
    source: {
      capture(target) {
        targets.push(target);
        return grab.promise;
      }
    },
    monitor: TEST_MONITOR,
    send(jpeg) {
      sent.push(jpeg);
      return true;
    },
    now: () => 0,
    log: noop
  });
  const ticked = frames.tick();
  assert.equal(targets.length, 1);

  async function answer() {
    grab.resolve(LEFT_DISPLAY);
    await ticked;
  }

  return {
    frames,
    sent,
    answer
  };
}

describe("a grab answered after Gemini was shown something else", () => {
  it("is not sent once another display is shared", async () => {
    const { frames, sent, answer } = grabbing();
    frames.share(OTHER_MONITOR);
    await answer();
    assert.deepEqual(sent, [], "no picture of the display that was left");
  });

  it("is not sent once only a region is shared", async () => {
    const { frames, sent, answer } = grabbing();
    frames.region = REGION;
    await answer();
    assert.deepEqual(sent, [], "no picture of the whole display");
  });
});
