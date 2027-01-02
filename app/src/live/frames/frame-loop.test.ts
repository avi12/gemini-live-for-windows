import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { FRAME_INTERVAL_MS } from "@/live/api/constants.ts";
import { createFakeScreen, flush, FRAME_BYTES, TEST_MONITOR } from "@/live/fakes.ts";

import { createFrameLoop } from "./frame-loop.ts";
import { createFrameSender } from "./frame-sender.ts";

const TICKS = 5;
// The first, the one out of turn and the one a second after it
const TICKS_AFTER_SHOWN_ANEW = 3;

function setup() {
  const screen = createFakeScreen([FRAME_BYTES]);
  const sent: Uint8Array[] = [];
  const loop = createFrameLoop(
    createFrameSender({
      source: screen.source,
      monitor: TEST_MONITOR,
      send(jpeg) {
        sent.push(jpeg);
        return true;
      },
      now: () => 0,
      log: () => undefined
    })
  );
  return {
    loop,
    sent,
    grabs: screen.targets
  };
}

describe("the frame loop", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("grabs no more once stopped", async () => {
    const { loop, grabs } = setup();
    loop.start();
    await flush();
    loop.stop();
    mock.timers.tick(FRAME_INTERVAL_MS * TICKS);
    await flush();
    assert.equal(grabs.length, 1);
  });

  it("grabs nothing when it is started after the conversation has ended", async () => {
    const { loop, grabs } = setup();
    loop.stop();
    loop.start();
    await flush();
    assert.equal(grabs.length, 0);
  });

  it("sends the same screen at once to someone who has not seen it, and goes on at its pace", async () => {
    const { loop, sent, grabs } = setup();
    loop.start();
    await flush();
    loop.showAnew();
    await flush();
    assert.equal(sent.length, 2, "without waiting for the next tick");

    mock.timers.tick(FRAME_INTERVAL_MS);
    await flush();
    loop.stop();
    assert.equal(grabs.length, TICKS_AFTER_SHOWN_ANEW, "one tick a second, as before");
    assert.equal(sent.length, 2);
  });

  it("sends what it is grabbing as someone else comes to look, and grabs nothing beside it", async () => {
    const { loop, sent, grabs } = setup();
    loop.start();
    loop.showAnew();
    await flush();
    loop.stop();
    assert.equal(grabs.length, 1);
    assert.equal(sent.length, 1);
  });

  it("grabs nothing for someone else while it is not running", async () => {
    const { loop, grabs } = setup();
    loop.showAnew();
    await flush();
    assert.equal(grabs.length, 0, "before it starts");

    loop.start();
    await flush();
    loop.stop();
    loop.showAnew();
    await flush();
    assert.equal(grabs.length, 1, "after it stopped");
  });
});
