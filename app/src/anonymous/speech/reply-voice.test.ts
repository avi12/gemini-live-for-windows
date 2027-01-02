import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createReplyVoice } from "@/anonymous/speech/reply-voice.ts";
import type { SpeechRequest } from "@/anonymous/speech/speech-client.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 12;
const SENTENCE_MS = 4000;
const SPOKEN_MARK = 7;
const OWN_MARK = 1;
const ONE_SECOND = 1000;

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function sound({ ms, mark }: { ms: number; mark: number }) {
  return new Uint8Array(ms * REPLY_BYTES_PER_MS).fill(mark);
}

function build({
  voice = null,
  hasFailed = false
}: {
  voice?: string | null;
  hasFailed?: boolean;
} = {}) {
  const state = {
    voice,
    hasFailed
  };
  const asked: string[] = [];
  const heard: string[] = [];
  const samples: number[] = [];
  const events: string[] = [];
  const reply = createReplyVoice({
    now: Date.now,
    voice: () => state.voice,
    speechKey: () => "KEY",
    async *speak({ text, voice: speaker }: SpeechRequest) {
      asked.push(`${speaker}: ${text}`);
      await Promise.resolve();

      if (state.hasFailed) {
        throw new Error("refused");
      }

      yield sound({
        ms: SENTENCE_MS,
        mark: SPOKEN_MARK
      });
    },
    createDecoder: () =>
      Promise.resolve({
        decode: mp3 => mp3,
        reset: () => Promise.resolve(),
        free: () => events.push("free")
      }),
    log: () => undefined,
    onReplyPcm16: pcm16 =>
      heard.push(`${pcm16[0] === SPOKEN_MARK ? "spoken" : "own"} ${pcm16.length / REPLY_BYTES_PER_MS}`),
    onSamplePcm16: pcm16 => samples.push(pcm16.length / REPLY_BYTES_PER_MS),
    onFlush: () => events.push("flush"),
    onComplete: () => events.push("complete")
  });

  // Three sentences of a second each, the way the server sends them: sound first, then its words
  function serveReply() {
    for (const [i, text] of ["One is here. ", "Two is here. ", "Three is here."].entries()) {
      reply.onAudio(
        sound({
          ms: ONE_SECOND,
          mark: OWN_MARK
        })
      );
      reply.onText({
        text,
        startMs: i * ONE_SECOND,
        endMs: (i + 1) * ONE_SECOND
      });
    }
    reply.onComplete();
  }

  return {
    reply,
    state,
    asked,
    heard,
    samples,
    events,
    serveReply
  };
}

async function advance(durationMs: number) {
  mock.timers.tick(durationMs);
  await settle();
}

describe("the reply's voice", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("passes Live's own sound through at once when no voice is chosen", async () => {
    const { asked, heard, events, serveReply } = build();
    serveReply();
    await settle();
    assert.deepEqual(heard, ["own 1000", "own 1000", "own 1000"]);
    assert.deepEqual(asked, []);
    assert.deepEqual(events, ["complete"]);
  });

  it("says each sentence in the chosen voice, asking for the next only when it is nearly due", async () => {
    const { asked, heard, events, serveReply } = build({ voice: "ursa" });
    serveReply();
    await settle();
    assert.deepEqual(asked, ["ursa: One is here."]);
    await advance(SENTENCE_MS);
    await advance(SENTENCE_MS);
    assert.deepEqual(asked, ["ursa: One is here.", "ursa: Two is here.", "ursa: Three is here."]);
    assert.deepEqual(heard, ["spoken 4000", "spoken 4000", "spoken 4000"]);
    assert.deepEqual(events, ["complete"]);
  });

  it("changes voice in the middle of a reply", async () => {
    const { state, asked, serveReply } = build({ voice: "ursa" });
    serveReply();
    await settle();
    state.voice = "orion";
    await advance(SENTENCE_MS);
    assert.equal(asked.at(-1), "orion: Two is here.");
  });

  it("falls back to Live's own sound for the rest of a reply the service refuses", async () => {
    const { asked, heard, serveReply } = build({
      voice: "ursa",
      hasFailed: true
    });
    serveReply();
    await settle();
    await advance(SENTENCE_MS);
    await advance(SENTENCE_MS);
    assert.equal(asked.length, 1);
    assert.equal(heard.length, 3);
    assert.ok(heard.every(each => each.startsWith("own")));
  });

  it("says nothing more after a barge-in", async () => {
    const { reply, asked, serveReply } = build({ voice: "ursa" });
    serveReply();
    await settle();
    reply.cut();
    await advance(SENTENCE_MS * 2);
    assert.equal(asked.length, 1);
  });

  it("plays a sample over Live's own sound, then says the cut sentence again and the rest", async () => {
    const { reply, heard, samples, events, serveReply } = build();
    serveReply();
    await settle();
    await advance(ONE_SECOND + 1);
    const heardBefore = heard.length;
    const sampling = reply.playSample({
      text: "Hi",
      voice: "vega"
    });
    await settle();
    assert.ok(events.includes("flush"));
    assert.deepEqual(samples, [SENTENCE_MS]);
    assert.equal(heard.length, heardBefore);
    await advance(SENTENCE_MS);
    await sampling;
    await advance(ONE_SECOND);
    const heardAfter = heard.slice(heardBefore);
    assert.equal(heardAfter.length, 2);
    assert.ok(heardAfter.every(each => each.startsWith("own")));
  });

  it("says what a sample cut off in the voice chosen by then, though the next reply has begun", async () => {
    const { reply, state, asked, serveReply } = build();
    serveReply();
    await settle();
    reply.onGeneration();
    state.voice = "ursa";
    const sampling = reply.playSample({
      text: "Hi",
      voice: "ursa"
    });
    await settle();
    await advance(SENTENCE_MS);
    await sampling;
    assert.deepEqual(asked, ["ursa: Hi", "ursa: One is here."]);
  });

  it("lets a later sample take an earlier one's place", async () => {
    const { reply } = build();
    const first = reply.playSample({
      text: "Hi",
      voice: "vega"
    });
    const second = reply.playSample({
      text: "Hi",
      voice: "ursa"
    });
    await settle();
    await first;
    await advance(SENTENCE_MS);
    await second;
  });

  it("plays a recorded sample without asking the service", async () => {
    const { reply, asked, samples } = build();
    const sampling = reply.playSample({
      mp3: sound({
        ms: ONE_SECOND,
        mark: OWN_MARK
      })
    });
    await settle();
    await advance(ONE_SECOND);
    await sampling;
    assert.deepEqual(samples, [ONE_SECOND]);
    assert.deepEqual(asked, []);
  });

  it("stops a sample on request, and the reply it cut into goes on", async () => {
    const { reply, heard, events, serveReply } = build();
    serveReply();
    await settle();
    const sample = {
      text: "Hi",
      voice: "vega"
    };
    const sampling = reply.playSample(sample);
    await settle();
    const heardBefore = heard.length;
    const flushes = events.filter(event => event === "flush").length;
    reply.stopSample(sample);
    await sampling;
    await settle();
    assert.equal(events.filter(event => event === "flush").length, flushes + 1);
    assert.ok(heard.length > heardBefore);
  });

  it("rejects a sample the service refuses", async () => {
    const { reply } = build({ hasFailed: true });
    await assert.rejects(
      reply.playSample({
        text: "Hi",
        voice: "vega"
      }),
      /refused/
    );
  });
});
