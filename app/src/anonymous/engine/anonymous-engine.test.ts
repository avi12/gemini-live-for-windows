import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { createAnonymousEngine } from "@/anonymous/engine/anonymous-engine.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  messageBody,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import { EngineKind, type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import { createFakeAudio, createFakeScreen, flush, TEST_MONITOR } from "@/live/fakes.ts";

const SETTLE_TURNS = 8;

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

describe("anonymous engine", () => {
  afterEach(() => mock.timers.reset());

  it("is the anonymous kind, plays decoded audio, flushes on barge-in and reports transcripts and the end", async () => {
    mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
    const wire = createFakeWire();
    const audio = createFakeAudio();
    const decoder = createFakeDecoder();
    const { engine } = createAnonymousEngine({
      monitor: TEST_MONITOR,
      audio: audio.audio,
      screen: createFakeScreen([new Uint8Array([1])]).source,
      log: () => undefined,
      session: {
        fetch: wire.fetch,
        tokens: createFakeTokens().provider,
        createDecoder: decoder.factory
      }
    });
    const events: LiveEvent[] = [];
    engine.onEvent(event => events.push(event));
    assert.equal(engine.kind, EngineKind.ANONYMOUS);

    const starting = engine.start();
    await settle();
    wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await starting;
    assert.ok(audio.calls.includes("start"));

    wire.serve(
      frameDownlink([
        [2, messageBody(["1", null, null, null, null, null, null, [["Hi"]]])],
        [3, messageBody(["2", [null, [Buffer.from([5, 6]).toString("base64")], null, null, null, ["Hey ", []]]])]
      ])
    );
    await settle();
    wire.serve(
      frameDownlink([
        [4, messageBody(["3", [null, null, null, []]])],
        [5, ["close"]]
      ])
    );
    await settle();
    assert.ok(events.every(({ kind }) => kind !== LiveEventKind.ENDED));
    // The connection that took over is closed before it answers: now Live is over
    wire.serve(
      frameDownlink([
        [1, STARTED_PAYLOAD],
        [2, ["close"]]
      ])
    );
    await settle();

    assert.deepEqual(
      audio.played.map(each => [...each]),
      [[5, 6]]
    );
    assert.ok(audio.calls.includes("flush"));
    assert.deepEqual(
      events.filter(event => event.kind === LiveEventKind.TRANSCRIPT),
      [
        {
          kind: LiveEventKind.TRANSCRIPT,
          utterance: 1,
          text: "Hi",
          isUser: true
        },
        {
          kind: LiveEventKind.TRANSCRIPT,
          utterance: 2,
          text: "Hey",
          isUser: false
        }
      ]
    );
    assert.deepEqual(events.at(-1), {
      kind: LiveEventKind.ENDED,
      reason: "sessionClosed"
    });
    await engine.dispose();
  });
});
