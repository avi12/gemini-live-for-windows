import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createReplyVoice } from "@/anonymous/speech/reply-voice.ts";
import { flush } from "@/live/fakes.ts";
import { createPublicVoicesPort } from "@/wiring/main-thread/controller/public-voices-port.ts";

const SETTLE_TURNS = 12;
const ONE_SECOND = 1000;
const STALL_MS = 3000;
const FIRST_MARK = 1;
const SECOND_MARK = 2;
const THIRD_MARK = 3;
const SAMPLE_MARK = 9;
const ANSWER_MARK = 5;

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function sound(mark: number) {
  return new Uint8Array(ONE_SECOND * REPLY_BYTES_PER_MS).fill(mark);
}

function build() {
  const heard: Uint8Array[] = [];
  const events: string[] = [];
  const reply = createReplyVoice({
    now: Date.now,
    voice: () => null,
    speechKey: () => "KEY",
    async *speak() {
      yield sound(ANSWER_MARK);
    },
    createDecoder: () =>
      Promise.resolve({
        decode: mp3 => mp3,
        reset: () => Promise.resolve(),
        free: () => undefined
      }),
    log: () => undefined,
    onReplyPcm16: pcm16 => heard.push(pcm16),
    onSamplePcm16: () => undefined,
    onFlush: () => events.push("flush"),
    onComplete: () => undefined
  });
  return {
    reply,
    heard,
    events
  };
}

describe("a sample over a reply whose sound came late", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("has the sentence it cuts into said again, though the network had stalled before it", async () => {
    const { reply, heard } = build();
    reply.onAudio(sound(FIRST_MARK));
    reply.onText({
      text: "One is here. ",
      startMs: 0,
      endMs: ONE_SECOND
    });
    await settle();
    mock.timers.tick(STALL_MS);
    await settle();
    reply.onAudio(sound(SECOND_MARK));
    reply.onText({
      text: "Two is here.",
      startMs: ONE_SECOND,
      endMs: 2 * ONE_SECOND
    });
    reply.onComplete();
    await settle();

    // The second sentence has only just begun when a voice is tried
    const heardBefore = heard.length;
    const sampling = reply.playSample({ mp3: sound(SAMPLE_MARK) });
    await settle();
    mock.timers.tick(ONE_SECOND);
    await settle();
    await sampling;
    mock.timers.tick(ONE_SECOND);
    await settle();
    await reply.close();

    const isSaidAgain = heard.slice(heardBefore).some(pcm16 => pcm16.includes(SECOND_MARK));
    assert.ok(isSaidAgain, "the sentence the sample cut into is said after it");
  });

  it("has a sentence said whose words were there before the stall, and its sound only after", async () => {
    const { reply, heard } = build();
    reply.onAudio(sound(FIRST_MARK));
    for (const [i, text] of ["One is here. ", "Two is here. ", "Three is here."].entries()) {
      reply.onText({
        text,
        startMs: i * ONE_SECOND,
        endMs: (i + 1) * ONE_SECOND
      });
    }
    await settle();
    mock.timers.tick(STALL_MS);

    // A voice is tried while nothing is heard, and the sound comes meanwhile
    const sampling = reply.playSample({ mp3: sound(SAMPLE_MARK) });
    reply.onAudio(sound(SECOND_MARK));
    reply.onAudio(sound(THIRD_MARK));
    reply.onComplete();
    await settle();
    mock.timers.tick(ONE_SECOND);
    await settle();
    await sampling;
    await reply.close();

    const [, second, third, ...more] = heard;
    assert.ok(second?.includes(SECOND_MARK), "the sentence whose sound was missing is said");
    assert.ok(third?.includes(THIRD_MARK), "and so is the one after it");
    assert.deepEqual(more, []);
  });
});

describe("a sample that another one took the place of", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("cannot be stopped any more, and the other is heard to its end", async () => {
    const { reply, events } = build();
    const tried = { mp3: sound(SAMPLE_MARK) };
    const first = reply.playSample(tried);
    const second = reply.playSample({
      text: "You have two meetings tomorrow.",
      voice: "ursa"
    });
    await settle();
    await first;
    events.length = 0;
    reply.stopSample(tried);
    assert.deepEqual(events, []);
    mock.timers.tick(ONE_SECOND);
    await settle();
    await second;
    await reply.close();
  });
});

// The Google engine has an answer said as a sample (google-engine.ts), by the player the voice card uses too
describe("an answer being said while the voice card is up", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("is not cut off by leaving the card, where no voice was tried", async () => {
    const { reply, events } = build();
    const { port, playThrough } = createPublicVoicesPort({
      dataDir: "",
      chosen: () => null,
      choose: () => Promise.resolve(),
      account: {
        isInUse: () => true,
        setAside: () => null,
        load: () => Promise.reject(new Error("not asked for"))
      },
      log: () => undefined
    });
    playThrough(reply);
    const saying = reply.playSample({
      text: "You have two meetings tomorrow.",
      voice: "ursa"
    });
    await settle();
    events.length = 0;
    await port.close();
    await settle();
    mock.timers.tick(ONE_SECOND);
    await settle();
    await saying;
    await reply.close();

    assert.deepEqual(events, [], "the speaker drops the answer");
  });
});
