import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createAnonymousSession } from "@/anonymous/session/anonymous-session.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  messageBody,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import { flush } from "@/live/fakes.ts";

const SETTLE_TURNS = 10;
const SAVE_FAILED: unknown = JSON.parse('{"__sm__":{"status":[[[13,"Internal error encountered."]]]}}');
const MIC_CHUNK_BYTES = 1280;
const PICTURE = Uint8Array.of(1);
const SETUP_KEY = "req0___data__";

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function serverMessage(slots: Record<number, unknown>) {
  const message: unknown[] = ["1"];
  for (const [slot, value] of Object.entries(slots)) {
    message[Number(slot)] = value;
  }
  return messageBody(Array.from(message, slot => slot ?? null));
}

function userSays(text: string) {
  return serverMessage({ 7: [[text]] });
}

function geminiSays(text: string) {
  return serverMessage({ 1: [null, null, null, null, null, [text, [], ["1"], 1]] });
}

function userFinished(text: string) {
  return serverMessage({ 7: [null, [text]] });
}

function geminiBegins(reply: string) {
  return serverMessage({ 1: [[3, 24_000, 1, reply]] });
}

const LOOKS_UP = serverMessage({ 3: [[[30, null, null, ["id", null, "google_search:search"]]]] });
const REPLY_COMPLETE = serverMessage({ 1: [null, null, []] });
const CUT_IN = serverMessage({ 1: [null, null, null, [["1-audio-stream"]]] });

// The sound in a POST, by the number each chunk of it is filled with
function soundIn(form: URLSearchParams | undefined) {
  return [...(form?.entries() ?? [])].flatMap(([key, value]) => {
    const message: unknown = key.startsWith("req") ? JSON.parse(value) : [];
    const encoded = Array.isArray(message) ? message[1]?.[2]?.[1]?.[0] : undefined;
    return typeof encoded === "string" ? [Buffer.from(encoded, "base64")[0]] : [];
  });
}

async function build({ isOnAccount = false }: { isOnAccount?: boolean } = {}) {
  const wire = createFakeWire();
  const heard: string[] = [];
  const session = createAnonymousSession({
    fetch: wire.fetch,
    tokens: createFakeTokens().provider,
    createDecoder: createFakeDecoder().factory,
    log: () => undefined,
    ...(isOnAccount && {
      accountHeaders: () => []
    }),
    listeners: {
      onAudio: () => undefined,
      onFlush: () => heard.push("flush"),
      onUserText: ({ text }) => heard.push(`user ${text}`),
      onModelText: ({ text }) => heard.push(`gemini ${text}`),
      onTakenOver: ({ isAskedAgain }) => heard.push(isAskedAgain ? "asked again" : "taken over"),
      onClosed: reason => heard.push(`closed ${reason}`)
    }
  });
  async function speak(second: number) {
    session.sendAudio(new Uint8Array(MIC_CHUNK_BYTES).fill(second));
    await settle();
  }

  async function serve(...payloads: readonly unknown[]) {
    wire.serve(payloads.map((payload, i) => frameDownlink([[i + 1, payload]])).join(""));
    await settle();
  }

  const opening = session.open();
  await settle();
  await serve(STARTED_PAYLOAD);
  await opening;
  return {
    wire,
    heard,
    session,
    serve,
    speak,
    setups: () => wire.posts.filter(({ query }) => query.has("$httpHeaders")).length
  };
}

describe("a connection the server drops", () => {
  it("is replaced unheard once it has answered, and the conversation goes on", async () => {
    const { heard, session, serve, setups } = await build();
    await serve(geminiSays("Paris."), SAVE_FAILED, ["close"]);
    assert.equal(setups(), 2);
    await serve(STARTED_PAYLOAD, geminiSays("Rome."));
    assert.deepEqual(heard, ["gemini Paris.", "taken over", "gemini Rome."]);
    await session.dispose();
  });

  it("takes a picture for as long as some connection is to carry it", async () => {
    const { session, serve } = await build();
    assert.equal(session.sendFrame(PICTURE), true);
    await serve(geminiSays("Paris."), SAVE_FAILED);
    assert.equal(session.sendFrame(PICTURE), true, "the next one sends it once it is open");
    await session.dispose();
    assert.equal(session.sendFrame(PICTURE), false);
  });

  it("keeps what is said while the next one opens, and starts its inputs again", async () => {
    const { wire, session, serve } = await build();
    session.sendAudio(new Uint8Array(MIC_CHUNK_BYTES));
    await settle();
    await serve(geminiSays("Paris."), SAVE_FAILED);
    const before = wire.posts.length;
    session.sendAudio(new Uint8Array(MIC_CHUNK_BYTES));
    await settle();
    assert.equal(wire.posts.length, before);
    await serve(STARTED_PAYLOAD);
    const sent = wire.posts.at(-1)?.form;
    assert.equal(sent?.get("count"), "2");
    assert.match(sent.get(SETUP_KEY) ?? "", /^\[null,\["1",/);
    await session.dispose();
  });

  it("cuts a reply still playing when the user speaks to the next one", async () => {
    const { heard, session, serve } = await build();
    await serve(geminiSays("A long story."), SAVE_FAILED);
    await serve(STARTED_PAYLOAD, userSays("Stop"), userSays("Stop it"));
    assert.deepEqual(heard, ["gemini A long story.", "taken over", "flush", "user Stop", "user Stop it"]);
    await session.dispose();
  });

  it("ends the session when it never answered", async () => {
    const { heard, setups, serve } = await build();
    await serve(geminiSays("Paris."), SAVE_FAILED);
    await serve(STARTED_PAYLOAD, SAVE_FAILED);
    assert.equal(setups(), 2);
    assert.deepEqual(heard, ["gemini Paris.", "taken over", `closed ${AnonymousFailure.SESSION_ERROR}`]);
  });

  it("opens nothing more after dispose", async () => {
    const { heard, session, serve, setups } = await build();
    await serve(geminiSays("Paris."), SAVE_FAILED);
    await session.dispose();
    await settle();
    assert.equal(setups(), 2);
    assert.deepEqual(heard, ["gemini Paris.", "taken over"]);
  });
});

describe("a question the dropped connection had not finished answering", () => {
  it("is asked again when a sound cut in while Gemini looked it up, and answered in the same place", async () => {
    const { wire, heard, session, serve, speak } = await build();
    await speak(1);
    await serve(userSays("Link me"), userFinished("Link me to it."));
    await serve(geminiBegins("1"), geminiSays("Checking."), LOOKS_UP, REPLY_COMPLETE);
    await speak(2);
    await serve(CUT_IN, SAVE_FAILED);
    await serve(STARTED_PAYLOAD);
    assert.deepEqual(soundIn(wire.posts.at(-1)?.form), [1], "without the sound that cut in");

    await serve(userSays("Link me"), userFinished("Link me to it."), geminiBegins("1"), geminiSays("Here."));
    assert.deepEqual(heard, [
      "user Link me",
      "user Link me to it.",
      "gemini Checking.",
      "flush",
      "flush",
      "asked again",
      "flush",
      "gemini Here."
    ]);
    await session.dispose();
  });

  it("is asked again when only the first words of the answer came", async () => {
    const { wire, session, serve, speak } = await build();
    await speak(1);
    await serve(userFinished("How far is the Moon?"), geminiBegins("1"), geminiSays("The Moon"), SAVE_FAILED);
    await serve(STARTED_PAYLOAD);
    assert.deepEqual(soundIn(wire.posts.at(-1)?.form), [1]);
    await session.dispose();
  });

  it("is not asked again once it was answered, nor when the person cut the answer off", async () => {
    for (const end of [REPLY_COMPLETE, CUT_IN]) {
      const { heard, session, serve, speak } = await build();
      await speak(1);
      await serve(userFinished("How far is the Moon?"), geminiBegins("1"), geminiSays("Far."), end, SAVE_FAILED);
      assert.equal(heard.at(-1), "taken over");
      await session.dispose();
    }
  });

  it("goes on in the middle of a sentence", async () => {
    const { wire, heard, session, serve, speak } = await build();
    await serve(geminiBegins("1"), geminiSays("Hello."), REPLY_COMPLETE);
    await speak(1);
    await serve(userSays("How"));
    await speak(2);
    await serve(SAVE_FAILED);
    await speak(3);
    await serve(STARTED_PAYLOAD, userSays("How far"));
    assert.deepEqual(soundIn(wire.posts.at(-1)?.form), [1, 2, 3]);
    assert.equal(heard.at(-1), "user How far");
    await session.dispose();
  });

  it("is given up when the same happens again and again", async () => {
    const { heard, serve, speak, session } = await build();
    await speak(1);
    await serve(userFinished("Link me to it."));
    for (let i = 0; i < 3; i += 1) {
      await serve(geminiBegins("1"), geminiSays("Checking."), LOOKS_UP, SAVE_FAILED);
      await serve(STARTED_PAYLOAD);
    }
    assert.deepEqual(
      heard.filter(each => each === "asked again" || each === "taken over"),
      ["asked again", "asked again", "taken over"]
    );
    await session.dispose();
  });

  it("does not end the conversation when the repeated one is cut off before a word of an answer", async () => {
    const { heard, session, serve, speak } = await build();
    await speak(1);
    await serve(userFinished("Link me to it."), geminiBegins("1"), geminiSays("Checking."), LOOKS_UP, SAVE_FAILED);
    await serve(STARTED_PAYLOAD, userFinished("Link me to it."), SAVE_FAILED);
    await serve(STARTED_PAYLOAD, geminiBegins("1"), geminiSays("Here."));
    assert.equal(heard.at(-1), "gemini Here.");
    await session.dispose();
  });

  it("is left to Google on an account, whose conversation it keeps", async () => {
    const { heard, session, serve, speak } = await build({ isOnAccount: true });
    await speak(1);
    await serve(userFinished("Link me to it."), geminiBegins("1"), geminiSays("Checking."), LOOKS_UP, SAVE_FAILED);
    assert.equal(heard.at(-1), "taken over");
    await session.dispose();
  });
});
