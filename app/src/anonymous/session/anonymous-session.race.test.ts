import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAnonymousSession } from "@/anonymous/session/anonymous-session.ts";
import { HttpStatus } from "@/anonymous/session/constants.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  messageBody,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import type { HttpFetch } from "@/anonymous/session/http.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 12;
const ANSWER = messageBody(["1", [null, null, null, null, null, ["Paris.", [], ["1"], 1]]]);
// How the server drops the connection after a reply (docs/live-transcript-wire.md)
const SAVE_FAILED: unknown = JSON.parse('{"__sm__":{"status":[[[13,"Internal error encountered."]]]}}');
const SETUP_PARAM = "$httpHeaders";
const SPOKEN_FIRST = new Uint8Array([1, 1]);
const SPOKEN_NEXT = new Uint8Array([2, 2]);
const SHOWN = new Uint8Array([3, 3]);

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

// A conversation that is going on, over a fake network whose setups can be answered by hand
async function converse() {
  const wire = createFakeWire();
  const heldSetups: PromiseWithResolvers<Response>[] = [];
  const closed: string[] = [];
  let isHoldingSetup = false;
  function fetch(...args: Parameters<HttpFetch>) {
    const isHeld = isHoldingSetup && new URL(args[0]).searchParams.has(SETUP_PARAM);
    if (!isHeld) {
      return wire.fetch(...args);
    }

    isHoldingSetup = false;
    const answer = Promise.withResolvers<Response>();
    heldSetups.push(answer);
    return answer.promise;
  }

  const session = createAnonymousSession({
    fetch,
    tokens: createFakeTokens().provider,
    createDecoder: createFakeDecoder().factory,
    log: () => undefined,
    listeners: {
      onAudio: () => undefined,
      onFlush: () => undefined,
      onUserText: () => undefined,
      onModelText: () => undefined,
      onTakenOver: () => undefined,
      onClosed: reason => closed.push(reason)
    }
  });
  async function serve(...payloads: readonly unknown[]) {
    wire.serve(payloads.map((payload, i) => frameDownlink([[i + 1, payload]])).join(""));
    await settle();
  }

  function holdNextSetup() {
    isHoldingSetup = true;
  }

  async function refuseHeldSetup() {
    heldSetups.at(-1)?.resolve(new Response("", { status: HttpStatus.OK }));
    await settle();
  }

  // The number and the sound of every mic input in the last POST
  function lastMicInputs() {
    const form = wire.posts.at(-1)?.form ?? new URLSearchParams();
    return [...form]
      .filter(([name]) => name.startsWith("req"))
      .map(([, value]) => {
        const [, [inputId, , [, chunk]]] = JSON.parse(value);
        return [inputId, chunk?.[0]];
      });
  }

  const opening = session.open();
  await settle();
  await serve(STARTED_PAYLOAD);
  await opening;
  return {
    wire,
    session,
    serve,
    closed,
    holdNextSetup,
    refuseHeldSetup,
    hasSent: (pcm16: Uint8Array) =>
      wire.posts.some(({ form }) =>
        [...form.values()].some(value => value.includes(`"${Buffer.from(pcm16).toString("base64")}"`))
      ),
    lastMicInputs
  };
}

describe("what is said while the connection changes", () => {
  it("reaches Gemini though the connection it waited for is refused and set up again", async () => {
    const { session, serve, closed, holdNextSetup, refuseHeldSetup, hasSent } = await converse();
    holdNextSetup();
    await serve(ANSWER, SAVE_FAILED);
    session.sendAudio(SPOKEN_FIRST);
    await settle();
    await refuseHeldSetup();
    session.sendAudio(SPOKEN_NEXT);
    await serve(STARTED_PAYLOAD);
    await session.dispose();

    assert.deepEqual(closed, []);
    assert.ok(hasSent(SPOKEN_NEXT), "the words after the refusal are sent");
    assert.ok(hasSent(SPOKEN_FIRST), "the words before the refusal are sent");
  });

  it("reaches Gemini though it still waited behind a POST when the server dropped the connection", async () => {
    const { wire, session, serve, closed, hasSent } = await converse();
    wire.hold();
    session.sendAudio(SPOKEN_FIRST);
    await settle();
    session.sendAudio(SPOKEN_NEXT);
    await settle();
    await serve(ANSWER, SAVE_FAILED);
    await serve(STARTED_PAYLOAD);
    await session.dispose();

    assert.deepEqual(closed, []);
    assert.ok(hasSent(SPOKEN_NEXT), "the words not yet sent go to the next connection");
  });

  it("takes the picture of the screen along that still waited with it", async () => {
    const { wire, session, serve, hasSent } = await converse();
    wire.hold();
    session.sendAudio(SPOKEN_FIRST);
    await settle();
    session.sendFrame(SHOWN);
    await serve(ANSWER, SAVE_FAILED);
    await serve(STARTED_PAYLOAD);
    await session.dispose();

    assert.ok(hasSent(SHOWN));
  });

  it("goes up in the order it was said, numbered anew for the connection that takes over", async () => {
    const { session, serve, holdNextSetup, refuseHeldSetup, lastMicInputs } = await converse();
    session.sendAudio(SPOKEN_FIRST);
    await settle();
    holdNextSetup();
    await serve(ANSWER, SAVE_FAILED);
    session.sendAudio(SPOKEN_FIRST);
    await refuseHeldSetup();
    session.sendAudio(SPOKEN_NEXT);
    await serve(STARTED_PAYLOAD);
    await session.dispose();

    // The first input says what sound it will be
    assert.deepEqual(lastMicInputs(), [
      ["1", undefined],
      ["2", Buffer.from(SPOKEN_FIRST).toString("base64")],
      ["3", Buffer.from(SPOKEN_NEXT).toString("base64")]
    ]);
  });
});
