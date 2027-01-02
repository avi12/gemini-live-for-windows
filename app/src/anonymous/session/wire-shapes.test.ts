import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAnonymousSession } from "@/anonymous/session/anonymous-session.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { DownlinkKind, eventsOfPayload, STATUS_KEY } from "@/anonymous/session/downlink-events.ts";
import { createDownlinkParser } from "@/anonymous/session/downlink-frames.ts";
import { createFakeDecoder, createFakeTokens, createFakeWire, frameDownlink } from "@/anonymous/session/fakes.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 8;
const FIXED_NOW = 1_700_000_000_000;
const SETUP_DONE = [[[null, [2]]]];
const INTERNAL_STATUS = {
  [STATUS_KEY]: {
    status: [[[13, "Internal error encountered."]]]
  }
};

// Every message after setup is [null, MSG]; one payload is a list of messages
function msg(body: unknown) {
  return [[null, body]];
}

// MSG = [?, [config, audio, complete, interrupted, ?, text], ?, ?, ?, ?, ?, user]
function reply(parts: Record<number, unknown>) {
  const slot: unknown[] = [];
  for (const [index, value] of Object.entries(parts)) {
    slot[Number(index)] = value;
  }

  return [null, slot];
}

function user(value: unknown) {
  const body: unknown[] = [];
  body[7] = value;
  return body;
}

describe("wire shapes: downlink framing", () => {
  it("splits one chunk across reads at every cut", () => {
    const text = frameDownlink([[3, msg(reply({ 5: ["שלום עולם"] }))]]);
    for (let cut = 1; cut < text.length; cut += 1) {
      const parser = createDownlinkParser();
      const first = parser.push(text.slice(0, cut));
      const second = parser.push(text.slice(cut));
      assert.equal(first.length + second.length, 1, `cut at ${cut}`);
    }
  });

  it("counts the length prefix in UTF-16 units, not bytes", () => {
    const json = JSON.stringify([[4, msg(reply({ 5: ["שלום עולם 😀"] }))]]);
    const utf8Bytes = new TextEncoder().encode(json).length;
    assert.ok(utf8Bytes > json.length);
    const parser = createDownlinkParser();
    const arrays = parser.push(`${json.length}\n${json}${frameDownlink([[5, ["noop"]]])}`);
    assert.deepEqual(
      arrays.map(({ id }) => id),
      [4, 5]
    );
  });

  it("survives a UTF-8 character cut in half between byte reads", () => {
    const text = frameDownlink([[6, msg(reply({ 5: ["שלום"] }))]]);
    const bytes = new TextEncoder().encode(text);
    const cut = bytes.indexOf(0xd7) + 1;
    const decoder = new TextDecoder();
    const parser = createDownlinkParser();
    const arrays = [
      ...parser.push(decoder.decode(bytes.slice(0, cut), { stream: true })),
      ...parser.push(decoder.decode(bytes.slice(cut), { stream: true }))
    ];
    assert.equal(arrays.length, 1);
    assert.deepEqual(eventsOfPayload(arrays[0]?.payload), [
      {
        kind: DownlinkKind.MODEL_TEXT,
        text: "שלום",
        startMs: 0,
        endMs: 0
      }
    ]);
  });

  it("carries the array id of each pair", () => {
    const parser = createDownlinkParser();
    const arrays = parser.push(
      frameDownlink([
        [9, ["noop"]],
        [10, ["close"]]
      ])
    );
    assert.deepEqual(
      arrays.map(({ id }) => id),
      [9, 10]
    );
  });
});

describe("wire shapes: messages", () => {
  it("ignores noop", () => {
    assert.deepEqual(eventsOfPayload(["noop"]), []);
  });

  it("reads close", () => {
    assert.deepEqual(eventsOfPayload(["close"]), [{ kind: DownlinkKind.CLOSE }]);
  });

  it("detects setup done from message[0] being set", () => {
    assert.deepEqual(eventsOfPayload(SETUP_DONE), [{ kind: DownlinkKind.STARTED }]);
  });

  it("ignores an input ack, message[5]", () => {
    const ack = [null, null, null, null, null, [["12", 1]]];
    assert.deepEqual(eventsOfPayload([ack]), []);
  });

  it("ignores an ack even when it carries a body", () => {
    const ack = [null, reply({ 5: ["x"] }), null, null, null, [["12", 1]]];
    assert.deepEqual(eventsOfPayload([ack]), []);
  });

  it("reads a partial then a final user transcript", () => {
    assert.deepEqual(eventsOfPayload(msg(user([["hel"]]))), [
      {
        kind: DownlinkKind.USER_TEXT,
        text: "hel",
        isFinal: false
      }
    ]);
    assert.deepEqual(eventsOfPayload(msg(user([null, ["hello there"]]))), [
      {
        kind: DownlinkKind.USER_TEXT,
        text: "hello there",
        isFinal: true
      }
    ]);
  });

  it("reads a Hebrew user transcript", () => {
    assert.deepEqual(eventsOfPayload(msg(user([null, ["מה שלומך"]]))), [
      {
        kind: DownlinkKind.USER_TEXT,
        text: "מה שלומך",
        isFinal: true
      }
    ]);
  });

  it("reads a reply text fragment, and where its sound is", () => {
    const events = eventsOfPayload(msg(reply({ 5: ["Hello", [], [null, 750_000_000], 1] })));
    assert.deepEqual(events, [
      {
        kind: DownlinkKind.MODEL_TEXT,
        text: "Hello",
        startMs: 0,
        endMs: 750
      }
    ]);
    assert.deepEqual(eventsOfPayload(msg(reply({ 5: [" there", [null, 750_000_000], ["1", 500_000_000]] }))), [
      {
        kind: DownlinkKind.MODEL_TEXT,
        text: " there",
        startMs: 750,
        endMs: 1500
      }
    ]);
  });

  it("decodes an MP3 chunk from base64", () => {
    const bytes = [0xff, 0xfb, 0x90, 0x00, 0x01];
    const [event] = eventsOfPayload(msg(reply({ 1: [Buffer.from(bytes).toString("base64")] })));
    assert.equal(event?.kind, DownlinkKind.AUDIO);
    assert.deepEqual(Array.from(event?.kind === DownlinkKind.AUDIO ? event.mp3 : []), bytes);
  });

  it("reads reply complete", () => {
    assert.deepEqual(eventsOfPayload(msg(reply({ 2: [1] }))), [{ kind: DownlinkKind.COMPLETE }]);
  });

  it("reads interrupted", () => {
    assert.deepEqual(eventsOfPayload(msg(reply({ 3: [1] }))), [{ kind: DownlinkKind.INTERRUPTED }]);
  });

  it("reads the generation config that comes before a turn's audio", () => {
    const events = eventsOfPayload(msg(reply({ 0: [3, 24_000, 1, "gen-A"] })));
    assert.deepEqual(events, [
      {
        kind: DownlinkKind.GENERATION,
        id: "gen-A"
      }
    ]);
  });

  it("reads status 13 as a status event, bare or inside a list", () => {
    const expected = [
      {
        kind: DownlinkKind.STATUS,
        code: 13,
        text: "Internal error encountered."
      }
    ];
    assert.deepEqual(eventsOfPayload(INTERNAL_STATUS), expected);
    assert.deepEqual(eventsOfPayload([INTERNAL_STATUS]), expected);
  });

  it("skips shapes it does not know without throwing", () => {
    assert.deepEqual(eventsOfPayload(msg(reply({ 9: ["?"] }))), []);
    assert.deepEqual(eventsOfPayload(null), []);
    assert.deepEqual(eventsOfPayload([[null, null]]), []);
  });
});

function setup() {
  const wire = createFakeWire();
  const tokens = createFakeTokens();
  const decoder = createFakeDecoder();
  const heard: string[] = [];
  const closed: string[] = [];
  const session = createAnonymousSession({
    fetch: wire.fetch,
    tokens: tokens.provider,
    createDecoder: decoder.factory,
    now: () => FIXED_NOW,
    timeZone: () => "Asia/Jerusalem",
    log: () => undefined,
    listeners: {
      onAudio: () => heard.push("audio"),
      onFlush: () => heard.push("interrupted"),
      onUserText: ({ text }) => heard.push(`user:${text}`),
      onModelText: ({ text }) => heard.push(`model:${text}`),
      onTakenOver: () => undefined,
      onClosed: reason => closed.push(reason)
    }
  });
  return {
    wire,
    session,
    heard,
    closed
  };
}

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

describe("wire shapes: session", () => {
  it("opens on setup done, then hears a turn in order, over a split read", async () => {
    const { wire, session, heard } = setup();
    const opening = session.open();
    await settle();
    wire.serve(frameDownlink([[1, SETUP_DONE]]));
    await opening;

    wire.serve(frameDownlink([[2, ["noop"]]]));
    wire.serve(frameDownlink([[3, msg(user([["ma"]]))]]));
    wire.serve(frameDownlink([[4, msg(user([null, ["שלום"]]))]]));
    const text = frameDownlink([[5, msg(reply({ 5: ["היי"] }))]]);
    wire.serve(text.slice(0, 7));
    wire.serve(text.slice(7));
    await settle();
    assert.deepEqual(heard, ["user:ma", "user:שלום", "model:היי"]);
  });

  it("ends with sessionError on status 13 mid-session", async () => {
    const { wire, session, closed } = setup();
    const opening = session.open();
    await settle();
    wire.serve(frameDownlink([[1, SETUP_DONE]]));
    await opening;
    wire.serve(frameDownlink([[2, [INTERNAL_STATUS]]]));
    await settle();
    assert.deepEqual(closed, [AnonymousFailure.SESSION_ERROR]);
  });

  it("fails open when status 13 arrives before setup", async () => {
    const { wire, session } = setup();
    const opening = session.open().then(
      () => "opened",
      (error: unknown) => (error instanceof Error ? error.message : String(error))
    );
    await settle();
    wire.serve(frameDownlink([[1, [INTERNAL_STATUS]]]));
    await settle();
    const outcome = await opening;
    assert.notEqual(outcome, "opened");
  });
});
