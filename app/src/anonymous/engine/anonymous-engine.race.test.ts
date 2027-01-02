import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { createAnonymousEngine } from "@/anonymous/engine/anonymous-engine.ts";
import {
  createFakeDecoder,
  createFakeTokens,
  createFakeWire,
  frameDownlink,
  messageBody,
  STARTED_PAYLOAD
} from "@/anonymous/session/fakes.ts";
import { type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import { noop } from "@/lib/noop.ts";
import { FRAME_INTERVAL_MS } from "@/live/api/constants.ts";
import { createFakeAudio, createFakeScreen, flush, TEST_MONITOR } from "@/live/fakes.ts";
import { createCaptionLog } from "@/pill/captions/caption-log.ts";

const SETTLE_TURNS = 8;
const PICTURE = Uint8Array.of(201, 202, 203, 204, 205, 206);
// Well before an unchanged picture is sent again anyway (FRAME_REFRESH_MS)
const SECONDS_AFTER = 6;
// How the server ends a connection
const CLOSE = ["close"];

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

function geminiSays(text: string) {
  return messageBody(["1", [null, null, null, null, null, [text, []]]]);
}

function userSays(text: string) {
  return messageBody(["1", null, null, null, null, null, null, [[text]]]);
}

function userSaid(text: string) {
  return messageBody(["1", null, null, null, null, null, null, [null, [text]]]);
}

const REPLY_DONE = messageBody(["1", [null, null, []]]);

// An engine that listens, whose server and clock are moved by hand
async function started() {
  let time = 0;
  const wire = createFakeWire();
  const { engine } = createAnonymousEngine({
    monitor: TEST_MONITOR,
    audio: createFakeAudio().audio,
    screen: createFakeScreen([PICTURE]).source,
    log: noop,
    now: () => time,
    session: {
      fetch: wire.fetch,
      tokens: createFakeTokens().provider,
      createDecoder: createFakeDecoder().factory
    }
  });
  const events: LiveEvent[] = [];
  engine.onEvent(event => events.push(event));

  // What the server sends on one connection, in one breath
  async function serve(...payloads: readonly unknown[]) {
    wire.serve(payloads.map((payload, i) => frameDownlink([[i + 1, payload]])).join(""));
    await settle();
  }

  // How many times the screen went up
  function countPictures() {
    const picture = Buffer.from(PICTURE).toString("base64");
    return wire.posts.filter(({ form }) => [...form.values()].some(value => value.includes(picture))).length;
  }

  async function passSecond() {
    time += FRAME_INTERVAL_MS;
    mock.timers.tick(FRAME_INTERVAL_MS);
    await settle();
  }

  const starting = engine.start();
  await settle();
  await serve(STARTED_PAYLOAD);
  await starting;
  await settle();
  return {
    engine,
    serve,
    transcripts: () => events.filter(event => event.kind === LiveEventKind.TRANSCRIPT),
    countPictures,
    passSecond
  };
}

// What the caption card shows for them
function linesOf(transcripts: ReturnType<Awaited<ReturnType<typeof started>>["transcripts"]>) {
  const captions = createCaptionLog({ onChange: noop });
  for (const event of transcripts) {
    captions.show(event);
  }

  return captions.lines.map(({ text }) => text);
}

beforeEach(() => mock.timers.enable({ apis: ["setInterval", "setTimeout"] }));
afterEach(() => mock.timers.reset());

describe("the user's final transcript", () => {
  // The captions a conversation shows for what the server sends in one breath
  async function captionsOf(...payloads: readonly unknown[]) {
    const { engine, serve, transcripts } = await started();
    await serve(...payloads);
    await engine.dispose();
    return transcripts();
  }

  it("leaves Gemini's line whole when it comes after Gemini began", async () => {
    const captions = await captionsOf(
      geminiSays("Let me quickly check "),
      userSaid("Search the web for today's weather."),
      geminiSays("for you.")
    );
    assert.equal(captions.at(-1)?.text, "Let me quickly check for you.");
    assert.deepEqual(linesOf(captions), ["Let me quickly check for you.", "Search the web for today's weather."]);
  });

  it("takes the place of the versions before it, also above an answer that has begun", async () => {
    const captions = await captionsOf(
      userSays("Search the web for the whether"),
      geminiSays("Let me quickly check "),
      userSaid("Search the web for the weather."),
      geminiSays("for you.")
    );
    assert.deepEqual(linesOf(captions), ["Search the web for the weather.", "Let me quickly check for you."]);
  });

  it("is told apart from the versions before it, and the reply after it is a line of its own", async () => {
    const captions = await captionsOf(
      geminiSays("Hello."),
      REPLY_DONE,
      userSays("What is"),
      userSaid("What is the capital?"),
      geminiSays("Paris.")
    );
    assert.deepEqual(captions, [
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 0,
        text: "Hello.",
        isUser: false
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 1,
        text: "What is",
        isUser: true
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 1,
        text: "What is the capital?",
        isUser: true,
        isFinal: true
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 2,
        text: "Paris.",
        isUser: false
      }
    ]);
  });
});

describe("the connection that takes over from one the server dropped", () => {
  it("is shown the screen, which Gemini knows nothing of on it", async () => {
    const { engine, serve, countPictures, passSecond } = await started();
    assert.equal(countPictures(), 1, "the first connection is shown the screen");

    // What the server does with no account after nearly every reply
    await serve(geminiSays("Paris."), CLOSE);
    await serve(STARTED_PAYLOAD);
    assert.equal(countPictures(), 2, "and so is the one that took over, as soon as it is open");

    for (let iSecond = 0; iSecond < SECONDS_AFTER; iSecond += 1) {
      await passSecond();
    }

    const shown = countPictures();
    await engine.dispose();
    assert.equal(shown, 2, "once is enough for a screen that stays as it is");
  });

  it("has captions of its own, also when the last one never said what was final", async () => {
    const { engine, serve, transcripts } = await started();
    await serve(userSays("Where is the Louvre?"), geminiSays("In Paris."), REPLY_DONE, CLOSE);
    await serve(STARTED_PAYLOAD, userSaid("And the Colosseum?"), geminiSays("In Rome."));
    await engine.dispose();
    assert.deepEqual(linesOf(transcripts()), ["Where is the Louvre?", "In Paris.", "And the Colosseum?", "In Rome."]);
  });

  it("answers what was left unanswered in the place of what there was of an answer", async () => {
    const { engine, serve, transcripts } = await started();
    await serve(userSaid("Link me to this issue."), geminiSays("Checking on "), CLOSE);
    await serve(STARTED_PAYLOAD, userSaid("Link me to this issue."), geminiSays("Here it is."));
    await engine.dispose();
    assert.deepEqual(linesOf(transcripts()), ["Link me to this issue.", "Here it is."]);
  });
});
