import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAnonymousSession } from "@/anonymous/session/anonymous-session.ts";
import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { STATUS_KEY } from "@/anonymous/session/downlink-events.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  GSESSION_ID,
  messageBody,
  pageResponse,
  redirectResponse,
  SESSION_ID,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 8;
const FIXED_NOW = 1_700_000_000_000;

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function setup({ reply }: { reply?: () => Response } = {}) {
  const wire = createFakeWire();
  const tokens = createFakeTokens({ reply });
  const decoder = createFakeDecoder();
  const heard: string[] = [];
  const audio: Uint8Array[] = [];
  const closed: string[] = [];
  const session = createAnonymousSession({
    fetch: wire.fetch,
    tokens: tokens.provider,
    createDecoder: decoder.factory,
    now: () => FIXED_NOW,
    timeZone: () => "Asia/Jerusalem",
    log: () => undefined,
    listeners: {
      onAudio: pcm16 => audio.push(pcm16),
      onFlush: () => heard.push("interrupted"),
      onUserText: ({ text }) => heard.push(`user:${text}`),
      onModelText: ({ text }) => heard.push(`model:${text}`),
      onTakenOver: () => undefined,
      onClosed: reason => closed.push(reason)
    }
  });
  return {
    wire,
    tokens,
    decoder,
    session,
    heard,
    audio,
    closed
  };
}

async function openStarted(parts: ReturnType<typeof setup>) {
  const opening = parts.session.open();
  await settle();
  parts.wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
  await opening;
}

function bodyOf({ post, index = 0 }: { post: { form: URLSearchParams }; index?: number }) {
  return JSON.parse(post.form.get(`req${index}___data__`) ?? "null");
}

function messagesOf(posts: readonly { form: URLSearchParams }[]) {
  return posts.flatMap(post => {
    const count = Number(post.form.get("count"));
    return Array.from({ length: count }, (_, index) =>
      bodyOf({
        post,
        index
      })
    );
  });
}

function chunk(bytes: number[]) {
  return [Buffer.from(bytes).toString("base64")];
}

describe("anonymous session handshake", () => {
  it("posts setup with the page headers, then listens with the session ids", async () => {
    const parts = setup();
    await openStarted(parts);

    const [open] = parts.wire.posts;
    assert.ok(open);
    assert.equal(open.query.get("VER"), "8");
    assert.equal(open.query.get("RID"), "51000");
    assert.equal(open.query.get("CVER"), "22");
    assert.equal(open.query.get("X-HTTP-Session-Id"), "gsessionid");
    assert.equal(
      open.query.get("$httpHeaders"),
      "X-Goog-Api-Key:KEY\r\nX-Server-Token:TOK\r\nX-WebChannel-Content-Type:application/json+protobuf\r\n"
    );
    assert.equal(open.headers.get("origin"), "https://gemini.google.com");
    assert.equal(open.form.get("count"), "1");
    assert.equal(open.form.get("ofs"), "0");
    const envelope = bodyOf({ post: open });
    assert.deepEqual(envelope[0]?.[0], [1, null, "en-US"]);
    assert.deepEqual(envelope[0]?.[10], ["Asia/Jerusalem"]);

    const [poll] = parts.wire.gets;
    assert.equal(poll?.get("SID"), SESSION_ID);
    assert.equal(poll?.get("gsessionid"), GSESSION_ID);
    assert.equal(poll?.get("RID"), "rpc");
    assert.equal(poll?.get("TYPE"), "xmlhttp");
    await parts.session.dispose();
  });

  it("fails with setupRejected when the server never answers setup", async () => {
    const parts = setup();
    const quick = createAnonymousSession({
      fetch: parts.wire.fetch,
      tokens: parts.tokens.provider,
      createDecoder: parts.decoder.factory,
      setupTimeoutMs: 5,
      log: () => undefined,
      listeners: {
        onAudio: () => undefined,
        onFlush: () => undefined,
        onUserText: () => undefined,
        onModelText: () => undefined,
        onTakenOver: () => undefined,
        onClosed: () => undefined
      }
    });
    await assert.rejects(quick.open(), /setupRejected/);
    // One fresh read of the page, then it gives up: never a loop
    assert.equal(parts.tokens.state.reads, 2);
  });

  it("fails with robotCheck on the sorry redirect and does not retry", async () => {
    const parts = setup({ reply: () => redirectResponse("https://www.google.com/sorry/index?continue=x") });
    await assert.rejects(parts.session.open(), /robotCheck/);
    assert.equal(parts.tokens.state.reads, 1);
    assert.equal(parts.wire.posts.length, 0);
  });

  it("fails with signInRequired on a sign-in redirect", async () => {
    const parts = setup({ reply: () => redirectResponse("https://accounts.google.com/ServiceLogin?x=1") });
    await assert.rejects(
      parts.session.open(),
      error => error instanceof AnonymousError && error.failure === AnonymousFailure.SIGN_IN_REQUIRED
    );
  });

  it("rejects a page without its values as unexpectedResponse", async () => {
    const parts = setup({ reply: () => pageResponse("<html></html>") });
    await assert.rejects(parts.session.open(), /unexpectedResponse/);
  });
});

describe("anonymous session uplink", () => {
  it("sends the mic config once, numbers inputs from 1, and puts frames at the video slot", async () => {
    const parts = setup();
    await openStarted(parts);
    parts.session.sendAudio(new Uint8Array([1, 2]));
    parts.session.sendAudio(new Uint8Array([3, 4]));
    parts.session.sendFrame(new Uint8Array([9]));
    await settle();

    const inputs = messagesOf(parts.wire.posts.slice(1)).map(message => message[1]);
    assert.deepEqual(
      inputs.map(input => input[0]),
      ["1", "2", "3", "4", "5"]
    );

    assert.deepEqual(inputs[0]?.[2], [[1, 16_000, null, null, [[[]]]]]);
    assert.deepEqual(inputs[1]?.[2], [null, [Buffer.from([1, 2]).toString("base64")]]);
    assert.deepEqual(inputs[3]?.[6], [null, [1, null, 0.7]]);
    const frame = inputs[4]?.[6];
    assert.equal(frame[2][0], Buffer.from([9]).toString("base64"));
    assert.deepEqual(frame[2][2], [1_700_000_000, 0]);

    const lastPost = parts.wire.posts.at(-1);
    assert.equal(lastPost?.query.get("SID"), SESSION_ID);
    assert.equal(lastPost?.query.get("gsessionid"), GSESSION_ID);
    assert.notEqual(lastPost?.form.get("ofs"), "0");
    await parts.session.dispose();
  });

  it("drops what is sent before the session is ready", () => {
    const parts = setup();
    parts.session.sendAudio(new Uint8Array([1]));
    assert.equal(parts.wire.posts.length, 0);
  });
});

describe("anonymous session downlink", () => {
  it("reads a chunk split across reads", async () => {
    const parts = setup();
    await openStarted(parts);
    const text = frameDownlink([[2, messageBody(["1", [null, null, null, null, null, ["Hel", []]]])]]);
    parts.wire.serve(text.slice(0, 7));
    await settle();
    assert.deepEqual(parts.heard, []);
    parts.wire.serve(text.slice(7));
    await settle();
    assert.deepEqual(parts.heard, ["model:Hel"]);
    await parts.session.dispose();
  });

  it("passes the user's transcript whole, partial then final, and the model's fragments", async () => {
    const parts = setup();
    await openStarted(parts);
    parts.wire.serve(
      frameDownlink([
        [2, messageBody(["2", null, null, null, null, null, null, [["Hello"]]])],
        [3, messageBody(["3", null, null, null, null, null, null, [null, ["Hello there"]]])],
        [4, messageBody(["4", [null, null, null, null, null, ["Hi ", []]]])],
        [5, messageBody(["5", [null, null, null, null, null, ["you", []]]])],
        [6, ["noop"]]
      ])
    );
    await settle();
    assert.deepEqual(parts.heard, ["user:Hello", "user:Hello there", "model:Hi ", "model:you"]);
    await parts.session.dispose();
  });

  it("decodes audio in order, and a barge-in drops what was queued and resets the decoder", async () => {
    const parts = setup();
    await openStarted(parts);
    parts.wire.serve(
      frameDownlink([
        [2, messageBody(["a", [[3, 24_000, 1, "1"], chunk([1, 2])]])],
        [3, messageBody(["b", [null, chunk([3])]])]
      ])
    );
    await settle();
    assert.deepEqual(
      parts.audio.map(each => [...each]),
      [[1, 2], [3]]
    );
    assert.deepEqual(parts.decoder.calls, ["reset"]);

    parts.wire.serve(frameDownlink([[4, messageBody(["c", [null, null, null, []]])]]));
    await settle();
    assert.deepEqual(parts.heard, ["interrupted"]);
    assert.deepEqual(parts.decoder.calls, ["reset", "reset"]);

    // The same generation again does not reset; a new one does
    parts.wire.serve(frameDownlink([[5, messageBody(["d", [[3, 24_000, 1, "2"]]])]]));
    await settle();
    assert.deepEqual(parts.decoder.calls, ["reset", "reset", "reset"]);
    await parts.session.dispose();
  });

  it("ends with sessionClosed when the server closes", async () => {
    const parts = setup();
    await openStarted(parts);
    parts.wire.serve(frameDownlink([[2, ["close"]]]));
    await settle();
    assert.deepEqual(parts.closed, [AnonymousFailure.SESSION_CLOSED]);
    parts.session.sendAudio(new Uint8Array([1]));
    await settle();
    assert.equal(parts.wire.posts.length, 1);
  });

  it("ends with sessionError on status 13", async () => {
    const parts = setup();
    await openStarted(parts);
    parts.wire.serve(
      frameDownlink([
        [
          2,
          [
            {
              [STATUS_KEY]: {
                status: [[[13, "Internal error (1100)"]]]
              }
            }
          ]
        ]
      ])
    );
    await settle();
    assert.deepEqual(parts.closed, [AnonymousFailure.SESSION_ERROR]);
  });

  it("frees the decoder on dispose", async () => {
    const parts = setup();
    await openStarted(parts);
    await parts.session.dispose();
    assert.ok(parts.decoder.calls.includes("free"));
    assert.deepEqual(parts.closed, []);
  });
});
