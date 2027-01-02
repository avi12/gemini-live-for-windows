import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAnonymousSession } from "@/anonymous/session/anonymous-session.ts";
import { createAudioPipeline } from "@/anonymous/session/audio-pipeline.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  messageBody,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import { buildMicConfig } from "@/anonymous/session/uplink-messages.ts";
import { createWebChannel } from "@/anonymous/session/web-channel.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 8;
const FIXED_NOW = 1_700_000_000_000;
const ONE_SECOND_OF_MIC_BYTES = 32_000;
const SECONDS_OVER_CAP = 6;
const SHORT_MS = 5;
const POLL_TEST_TIMEOUT_MS = 5000;

// A promise a test can release by hand
function createGate() {
  const { promise, resolve } = Promise.withResolvers<void>();
  return {
    opened: promise,
    release: resolve
  };
}

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function build(overrides: Partial<Parameters<typeof createAnonymousSession>[0]> = {}) {
  const wire = createFakeWire();
  const decoder = createFakeDecoder();
  const closed: string[] = [];
  const session = createAnonymousSession({
    fetch: wire.fetch,
    tokens: createFakeTokens().provider,
    createDecoder: decoder.factory,
    now: () => FIXED_NOW,
    timeZone: () => "UTC",
    log: () => undefined,
    listeners: {
      onAudio: () => undefined,
      onFlush: () => undefined,
      onUserText: () => undefined,
      onModelText: () => undefined,
      onTakenOver: () => undefined,
      onClosed: reason => closed.push(reason)
    },
    ...overrides
  });
  return {
    wire,
    decoder,
    session,
    closed
  };
}

// Where Live says which conversation the finished turn was kept in
function conversationBody(id: string) {
  return messageBody([null, null, null, null, null, null, [[null, null, [[id]]]]]);
}

describe("going on with a conversation", () => {
  async function opened(overrides: Parameters<typeof build>[0]) {
    const parts = build(overrides);
    const opening = parts.session.open();
    await settle();
    parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await opening;
    return parts;
  }

  function setupText({ wire }: ReturnType<typeof build>) {
    return wire.posts
      .filter(({ query }) => query.has("$httpHeaders"))
      .at(-1)
      ?.form.toString();
  }

  it("connects again in the conversation something else added to", async () => {
    const parts = await opened({ accountHeaders: () => ["Authorization:proof"] });
    assert.doesNotMatch(setupText(parts) ?? "", /c_/);
    parts.wire.serve(frameDownlink([[2, conversationBody("c_live")]]));
    await settle();
    assert.equal(parts.session.conversationId, "c_live");

    const going = parts.session.continueIn("c_answer");
    await settle();
    assert.match(setupText(parts) ?? "", /c_answer/);
    parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await going;
    assert.deepEqual(parts.closed, []);
    await parts.session.dispose();
  });

  it("takes over from a connection that was still opening, which then ends nothing", async () => {
    const parts = await opened({ accountHeaders: () => ["Authorization:proof"] });
    const overtaken = parts.session.continueIn("c_first");
    await settle();
    const going = parts.session.continueIn("c_second");
    await settle();
    assert.match(setupText(parts) ?? "", /c_second/);
    parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await Promise.all([overtaken, going]);
    assert.deepEqual(parts.closed, []);
    await parts.session.dispose();
  });

  it("takes over from the first connection too, and the conversation opens on it", async () => {
    const parts = build({ accountHeaders: () => ["Authorization:proof"] });
    const opening = parts.session.open();
    await settle();
    const going = parts.session.continueIn("c_answer");
    await settle();
    assert.match(setupText(parts) ?? "", /c_answer/);
    parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await Promise.all([opening, going]);
    assert.deepEqual(parts.closed, []);
    await parts.session.dispose();
  });

  it("opens one connection when it is asked before the first, in that conversation", async () => {
    const parts = build({ accountHeaders: () => ["Authorization:proof"] });
    const opening = parts.session.open();
    const going = parts.session.continueIn("c_answer");
    await settle();
    assert.equal(parts.wire.posts.length, 1);
    assert.match(setupText(parts) ?? "", /c_answer/);
    parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await Promise.all([opening, going]);
    await parts.session.dispose();
  });

  it("names the account on the connection", async () => {
    const parts = await opened({ accountHeaders: () => ["Authorization:proof"] });
    assert.match(parts.wire.posts[0]?.query.get("$httpHeaders") ?? "", /Authorization:proof/);
    await parts.session.dispose();
  });
});

describe("an end during open", () => {
  it("rejects open when the server closes in the same breath as it answers", async () => {
    const { session, wire } = build();
    const outcome = assert.rejects(session.open(), /sessionClosed/);
    await settle();
    wire.serve(
      frameDownlink([
        [1, STARTED_PAYLOAD],
        [2, ["close"]]
      ])
    );
    await outcome;
    await session.dispose();
  });
});

describe("dispose during open", () => {
  it("rejects open when disposed after the channel exists but before the setup answer", async () => {
    const { session, decoder } = build();
    const opening = session.open();
    const outcome = assert.rejects(opening, /sessionClosed/);
    await settle();
    await session.dispose();
    await outcome;
    assert.deepEqual(decoder.calls, ["free"]);
  });

  it("starts nothing when disposed while the decoder is loading", async () => {
    const wire = createFakeWire();
    const decoder = createFakeDecoder();
    const gate = createGate();
    const { session } = build({
      fetch: wire.fetch,
      async createDecoder() {
        await gate.opened;
        return decoder.decoder;
      }
    });
    const outcome = assert.rejects(session.open(), /sessionClosed/);
    await session.dispose();
    gate.release();
    await outcome;
    assert.equal(wire.posts.length, 0);
    assert.deepEqual(decoder.calls, ["free"]);
  });

  it("starts nothing when disposed while the page tokens load", async () => {
    const wire = createFakeWire();
    const tokens = createFakeTokens();
    const gate = createGate();
    const { session } = build({
      fetch: wire.fetch,
      tokens: {
        ...tokens.provider,
        async get() {
          await gate.opened;
          return tokens.provider.get();
        }
      }
    });
    const outcome = assert.rejects(session.open(), /sessionClosed/);
    await settle();
    await session.dispose();
    gate.release();
    await outcome;
    assert.equal(wire.posts.length, 0);
    assert.equal(wire.gets.length, 0);
  });
});

describe("uplink queue", () => {
  it("ends with sendRefused when seconds of mic audio pile up", async () => {
    const { session, wire, closed } = build();
    const opening = session.open();
    await settle();
    wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await opening;
    // The POST never answers, so everything after the first batch queues
    wire.hold();
    for (let i = 0; i < SECONDS_OVER_CAP + 1; i += 1) {
      session.sendAudio(new Uint8Array(ONE_SECOND_OF_MIC_BYTES));
    }

    await settle();
    assert.deepEqual(closed, [AnonymousFailure.SEND_REFUSED]);
    await session.dispose();
  });
});

describe("audio pipeline close", () => {
  it("frees the decoder once and ignores calls after close", async () => {
    const { decoder, calls } = createFakeDecoder();
    const heard: Uint8Array[] = [];
    const pipeline = createAudioPipeline({
      decoder,
      onPcm16: pcm => heard.push(pcm)
    });
    await pipeline.close();
    await pipeline.close();
    pipeline.push(new Uint8Array([1]));
    pipeline.cut();
    pipeline.restart();
    await settle();
    assert.deepEqual(calls, ["free"]);
    assert.equal(heard.length, 0);
  });
});

describe("web channel poll", () => {
  async function started(options: { stallMs?: number; retryDelayMs?: number }) {
    const wire = createFakeWire();
    const channel = createWebChannel({
      fetch: wire.fetch,
      tokens: await createFakeTokens().provider.get(),
      ...options
    });
    await channel.open(buildMicConfig("0"));
    return {
      wire,
      channel
    };
  }

  it("re-polls a stalled poll instead of failing", { timeout: POLL_TEST_TIMEOUT_MS }, async () => {
    const { wire, channel } = await started({
      stallMs: SHORT_MS,
      retryDelayMs: 0
    });
    const ends: unknown[] = [];
    channel.listen({
      onArrays: () => undefined,
      onEnd: error => ends.push(error)
    });
    while (wire.gets.length < 2) {
      await new Promise(resolve => setTimeout(resolve, SHORT_MS));
    }

    assert.deepEqual(ends, []);
    channel.stop();
  });

  it("pauses after a poll that ends at once", async () => {
    const { wire, channel } = await started({ retryDelayMs: 60_000 });
    channel.listen({
      onArrays: () => undefined,
      onEnd: () => undefined
    });
    await settle();
    wire.endDownlink();
    await settle();
    assert.equal(wire.gets.length, 1);
    channel.stop();
  });
});
