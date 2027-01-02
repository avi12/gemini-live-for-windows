import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createFakeAudio, flush, PCM_BYTES } from "@/live/fakes.ts";

import { keepSound } from "./sound.ts";

const REFUSED = "Speaker: not found";

function setup({ reopen = () => Promise.resolve() }: { reopen?: () => Promise<void> } = {}) {
  const fake = createFakeAudio({ reopen });
  let losses = 0;
  const sound = keepSound({
    audio: fake.audio,
    onLost() {
      losses += 1;
    }
  });
  return {
    sound,
    breakOff: fake.breakOff,
    hear: () => fake.emitChunk(PCM_BYTES),
    get reopenings() {
      return fake.calls.filter(call => call === "followDevices").length;
    },
    get losses() {
      return losses;
    }
  };
}

describe("a conversation's sound", () => {
  it("is opened once more by itself when it breaks off", async () => {
    const kept = setup();
    kept.hear();
    kept.breakOff();
    await flush();
    assert.equal(kept.reopenings, 1);
    assert.equal(kept.losses, 0);
  });

  it("is opened again each time, as long as it was heard in between", async () => {
    const kept = setup();
    for (const expected of [1, 2]) {
      kept.breakOff();
      await flush();
      kept.hear();
      assert.equal(kept.reopenings, expected);
    }
    assert.equal(kept.losses, 0);
  });

  it("is lost when the devices will not open again", async () => {
    const kept = setup({ reopen: () => Promise.reject(new Error(REFUSED)) });
    kept.breakOff();
    await flush();
    assert.equal(kept.reopenings, 1);
    assert.equal(kept.losses, 1);
  });

  it("is lost, and not asked for without end, when it breaks off again before anything is heard", async () => {
    const kept = setup();
    kept.breakOff();
    await flush();
    kept.breakOff();
    kept.breakOff();
    await flush();
    assert.equal(kept.reopenings, 1);
    assert.equal(kept.losses, 1);
  });

  it("is not missed when the conversation ends while it is opened again", async () => {
    const reopening = Promise.withResolvers<void>();
    const kept = setup({ reopen: () => reopening.promise });
    kept.breakOff();
    kept.sound.stop();
    reopening.reject(new Error("The audio was closed while it was opening"));
    await flush();
    kept.breakOff();
    assert.equal(kept.losses, 0);
    assert.equal(kept.reopenings, 1);
  });

  it("drops the end of an older attempt once the sound was back in between", async () => {
    const first = Promise.withResolvers<void>();
    const attempts = [first.promise, Promise.withResolvers<void>().promise];
    const kept = setup({ reopen: async () => attempts.shift() });
    kept.breakOff();
    kept.hear();
    kept.breakOff();
    first.reject(new Error(REFUSED));
    await flush();
    assert.equal(kept.reopenings, 2);
    assert.equal(kept.losses, 0);
  });
});
