import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createFakeDecoder } from "@/anonymous/session/fakes.ts";
import { createPlaybackReports } from "@/anonymous/session/playback-reports.ts";
import { createReplyPlayer } from "@/anonymous/session/reply-player.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 12;
const ONE_SECOND = 1000;
// Where a report says that a reply began, that it is over, and which one it is about (playback-reports.ts)
const STARTED_SLOT = 0;
const ENDED_SLOT = 1;
const GENERATION_SLOT = 5;
const FILLER = "2";
const ANSWER = "3";

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function secondOfSound() {
  return new Uint8Array(ONE_SECOND * REPLY_BYTES_PER_MS);
}

function build() {
  const started: unknown[] = [];
  const ended: unknown[] = [];
  const playback = createPlaybackReports({
    now: Date.now,
    send(report) {
      if (report[STARTED_SLOT]) {
        started.push(report[GENERATION_SLOT]);
      }

      if (report[ENDED_SLOT]) {
        ended.push(report[GENERATION_SLOT]);
      }
    }
  });
  const { decoder, factory } = createFakeDecoder();
  const player = createReplyPlayer({
    now: Date.now,
    voice: () => null,
    speechKey: () => undefined,
    async *speak() {},
    createDecoder: factory,
    log: () => undefined,
    decoder,
    playback,
    play: () => undefined,
    flush: () => undefined
  });
  return {
    player,
    playback,
    started,
    ended
  };
}

describe("a reply named in the same breath as the one before it ends", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("is not reported as heard to its end before any of it came", async () => {
    const { player, playback, ended } = build();
    player.onGeneration(FILLER);
    player.onAudio(secondOfSound());
    await settle();
    // "Let me check" is over and the answer is named, both in one read of the downlink
    player.onComplete();
    player.onGeneration(ANSWER);
    await settle();
    mock.timers.tick(ONE_SECOND * 2);
    await settle();
    playback.stop();
    await player.close();

    assert.ok(!ended.includes(ANSWER), `reported as over: ${ended.join()}`);
  });

  it("is the one a barge-in cuts, though its name still waited behind the sound before it", async () => {
    const { player, ended } = build();
    player.onGeneration(FILLER);
    player.onAudio(secondOfSound());
    await settle();
    player.onComplete();
    player.onGeneration(ANSWER);
    player.onInterrupted();
    await settle();
    await player.close();

    assert.deepEqual(ended, [ANSWER]);
  });
});

describe("a reply on the connection that takes over", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("is reported on though it has the name of the one before, each connection counting from the start", async () => {
    const { player, started } = build();
    player.onGeneration(FILLER);
    player.onAudio(secondOfSound());
    await settle();
    player.onConnectionLeft();
    player.onGeneration(FILLER);
    player.onAudio(secondOfSound());
    await settle();
    player.onConnectionLeft();
    await player.close();

    assert.deepEqual(started, [FILLER, FILLER]);
  });

  it("is not told of a reply that was named before it, but had its turn after", async () => {
    const { player, started } = build();
    player.onGeneration(FILLER);
    player.onAudio(secondOfSound());
    player.onConnectionLeft();
    await settle();
    await player.close();

    assert.deepEqual(started, []);
  });
});
