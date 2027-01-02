import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";

import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createPlaybackReports } from "@/anonymous/session/playback-reports.ts";

function setup(context: TestContext) {
  context.mock.timers.enable({ apis: ["setTimeout", "Date"] });
  const sent: unknown[] = [];
  const reports = createPlaybackReports({
    now: Date.now,
    send: report => sent.push(report)
  });
  reports.onGeneration("1");
  return {
    reports,
    sent,
    wait: (waitMs: number) => context.mock.timers.tick(waitMs)
  };
}

function audioOf(durationMs: number) {
  return new Uint8Array(durationMs * REPLY_BYTES_PER_MS);
}

describe("playback reports", () => {
  it("says playback started, and how far it is every second", context => {
    const { reports, sent, wait } = setup(context);
    reports.onAudio(audioOf(5000));
    wait(1000);

    assert.deepEqual(sent, [
      [[], null, "0", null, null, "1"],
      [null, null, "0", null, [[0, 0]], "1", []],
      [null, null, "1000000", [], [[1, 0]], "1"]
    ]);
    reports.stop();
  });

  it("says where a barge-in cut the reply, and then falls silent", context => {
    const { reports, sent, wait } = setup(context);
    reports.onAudio(audioOf(5000));
    wait(500);
    reports.onInterrupted();
    wait(5000);

    assert.deepEqual(sent.at(-1), [null, [3], "500000", null, [[0, 500_000_000]], "1"]);
  });

  it("says a reply finished once all of it was heard", context => {
    const { reports, sent, wait } = setup(context);
    reports.onAudio(audioOf(1500));
    reports.onComplete();
    wait(1000);
    wait(500);
    wait(5000);

    assert.deepEqual(sent.at(-1), [null, [1], "1500000", null, [[1, 500_000_000]], "1"]);
  });

  it("does not count a gap in the audio as heard", context => {
    const { reports, sent, wait } = setup(context);
    reports.onAudio(audioOf(200));
    wait(900);
    reports.onAudio(audioOf(1000));
    wait(100);

    assert.deepEqual(sent.at(-1), [null, null, "1000000", [], [[0, 300_000_000]], "1"]);
    reports.stop();
  });

  it("says nothing of a reply that outlived its connection", context => {
    const { reports, sent, wait } = setup(context);
    reports.onAudio(audioOf(5000));
    reports.stop();
    const told = sent.length;
    reports.onAudio(audioOf(5000));
    wait(5000);
    reports.onInterrupted();

    assert.equal(sent.length, told);
  });

  it("reports an interruption even with nothing playing, without a position", context => {
    const { reports, sent } = setup(context);
    reports.onInterrupted();

    assert.deepEqual(sent, [[null, [3], "0", null, null, "1"]]);
  });
});
