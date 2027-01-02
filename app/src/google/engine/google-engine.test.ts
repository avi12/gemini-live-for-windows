import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { EngineKind, type LiveEvent, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { createSharedView } from "@/google/shared-view.ts";
import type { GeminiAsker } from "@/google/text/ask-gemini.ts";
import { createEmitter } from "@/lib/emitter.ts";
import { createFakeEngine } from "@/pill/testing/fake-engine.ts";
import { PRIMARY } from "@/pill/testing/fake-monitors.ts";

import { createGoogleEngine } from "./google-engine.ts";

const CONVERSATION = "c_live";
const REQUEST = "send me a link about otters";
const ANSWER = {
  text: "Here it is.",
  links: [
    {
      title: "Otter",
      uri: "https://en.wikipedia.org/wiki/Otter"
    }
  ],
  conversationId: "c_answer"
};
const SCREEN_JPEG = new Uint8Array([1]);
const CAMERA_JPEG = new Uint8Array([2]);
const TICK_MS = 150;
// Past the settling of the request and the longest wait for Gemini to finish
const DETOUR_MS = 30_000;
// The request has settled and Gemini is still waited for
const SETTLED_MS = 1500;
const TURNS_PER_TICK = 6;

async function pass(durationMs: number) {
  for (let passed = 0; passed < durationMs; passed += TICK_MS) {
    mock.timers.tick(TICK_MS);

    for (let turn = 0; turn < TURNS_PER_TICK; turn += 1) {
      await Promise.resolve();
    }
  }
}

function setup({
  voice = null,
  ask = () => Promise.resolve(ANSWER)
}: {
  voice?: string | null;
  ask?: GeminiAsker;
} = {}) {
  const fake = createFakeEngine({
    kind: EngineKind.GOOGLE,
    monitor: PRIMARY
  });
  const calls: string[] = [];
  const takeOvers = createEmitter<void>();
  const asked: Parameters<GeminiAsker>[0][] = [];
  // What is being said of its own accord, an answer or a voice being tried; none at first
  let saying: object = {};

  // A voice on the card, which is said by the same connection
  function tryVoice() {
    saying = { text: "Hello" };
  }

  const view = createSharedView({
    media: {
      readScreenText: () => Promise.resolve(undefined),
      openWebcam: () =>
        Promise.resolve({
          grab: () => ({ jpeg: CAMERA_JPEG }),
          dispose() {
            calls.push("camera closed");
            return Promise.resolve();
          }
        })
    },
    screen: {
      capture: () => Promise.resolve(SCREEN_JPEG)
    },
    log: {
      write: () => undefined
    }
  });
  const engine = createGoogleEngine({
    live: {
      engine: fake.engine,
      playSample(sample) {
        saying = sample;
        calls.push(`say ${sample.voice}: ${sample.text}`);
        return Promise.resolve();
      },
      stopSample(sample) {
        const isMeant = sample === saying;
        if (isMeant) {
          calls.push("stop saying");
        }
      },
      conversationId: () => CONVERSATION,
      continueIn(id) {
        calls.push(`continue in ${id}`);
        takeOvers.emit();
        return Promise.resolve();
      },
      onTakenOver: takeOvers.subscribe
    },
    ask(question) {
      asked.push(question);
      return ask(question);
    },
    voice: () => voice,
    view,
    log: {
      write: () => undefined
    }
  });
  const events: LiveEvent[] = [];
  engine.onEvent(event => events.push(event));
  return {
    fake,
    engine,
    view,
    calls,
    asked,
    events,
    tryVoice,
    say: (text: string) =>
      fake.emit({
        kind: LiveEventKind.TRANSCRIPT,
        text,
        isUser: true
      })
  };
}

describe("the Google engine", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("asks for a link in Live's own conversation, then shows it, goes on in it and says it", async () => {
    const { asked, calls, events, say } = setup({ voice: "nova" });
    say(REQUEST);
    await pass(DETOUR_MS);
    assert.equal(asked.length, 1);
    assert.equal(asked[0]?.conversationId, CONVERSATION);
    assert.match(asked[0].prompt, /otters/);
    assert.deepEqual(calls, ["continue in c_answer", "say nova: Here it is."]);
    assert.deepEqual(
      events.find(({ kind }) => kind === LiveEventKind.LINKS),
      {
        kind: LiveEventKind.LINKS,
        links: ANSWER.links
      }
    );
  });

  it("asks with the whole sentence when the person goes on after a pause", async () => {
    const { asked, say } = setup();
    say("create an event tomorrow");
    await pass(SETTLED_MS);
    say("create an event tomorrow at five with Dana");
    await pass(DETOUR_MS);
    assert.deepEqual(
      asked.map(({ prompt }) => prompt),
      ["create an event tomorrow at five with Dana"]
    );
  });

  it("takes up what was asked meanwhile once the request at hand is answered", async () => {
    const answer = Promise.withResolvers<typeof ANSWER>();
    const { fake, asked, say } = setup({ ask: () => answer.promise });
    say(REQUEST);
    await pass(DETOUR_MS);
    fake.emit({
      kind: LiveEventKind.TRANSCRIPT,
      text: "One moment.",
      isUser: false
    });
    say("delete my meeting tomorrow");
    await pass(DETOUR_MS);
    assert.equal(asked.length, 1);
    answer.resolve(ANSWER);
    await pass(DETOUR_MS);
    assert.deepEqual(
      asked.slice(1).map(({ prompt }) => prompt),
      ["delete my meeting tomorrow"]
    );
  });

  it("answers the same request again when it is asked again", async () => {
    const { asked, say } = setup();
    say(REQUEST);
    await pass(DETOUR_MS);
    say(REQUEST);
    await pass(DETOUR_MS);
    assert.equal(asked.length, 2);
  });

  it("asks nothing once the conversation is over", async () => {
    const { engine, asked, say } = setup();
    say("delete my meeting tomorrow");
    await pass(SETTLED_MS);
    await engine.dispose();
    await pass(DETOUR_MS);
    assert.deepEqual(asked, []);
  });

  it("closes a camera that opens after the conversation has ended", async () => {
    const { engine, calls } = setup();
    const opening = engine.useCamera(true);
    // It is on its way by the time the conversation ends
    await Promise.resolve();
    await engine.dispose();
    await opening;
    assert.deepEqual(calls, ["camera closed"]);
  });

  it("says the answer in a voice of Gemini's when Live's own is the chosen one", async () => {
    const { calls, say } = setup();
    say(REQUEST);
    await pass(DETOUR_MS);
    assert.ok(calls.includes("say ursa: Here it is."));
  });

  it("leaves everything else to Live", async () => {
    const { asked, events, say } = setup();
    say("how are you");
    await pass(DETOUR_MS);
    assert.deepEqual(asked, []);
    assert.deepEqual(events, [
      {
        kind: LiveEventKind.TRANSCRIPT,
        text: "how are you",
        isUser: true
      }
    ]);
  });

  it("listens again when the question fails", async () => {
    const { calls, events, say } = setup({ ask: () => Promise.reject(new Error("no answer")) });
    say(REQUEST);
    await pass(DETOUR_MS);
    assert.deepEqual(events.at(-1), {
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    assert.deepEqual(calls, []);
  });

  it("drops an answer that comes after the conversation has ended", async () => {
    const answer = Promise.withResolvers<typeof ANSWER>();
    const { engine, calls, say } = setup({ ask: () => answer.promise });
    say(REQUEST);
    await pass(DETOUR_MS);
    await engine.dispose();
    answer.resolve(ANSWER);
    await pass(TICK_MS);
    assert.deepEqual(calls, []);
  });

  it("stops reading an answer out when the person talks over it", async () => {
    const { calls, say } = setup();
    say(REQUEST);
    await pass(DETOUR_MS);
    say("thank you");
    assert.equal(calls.at(-1), "stop saying");
  });

  it("does not stop a voice being tried on the card when the person talks, answered before or not", async () => {
    const { calls, tryVoice, say } = setup();
    tryVoice();
    say(REQUEST);
    await pass(DETOUR_MS);
    tryVoice();
    say("thank you");
    assert.deepEqual(calls, ["continue in c_answer", "say ursa: Here it is."]);
  });

  it("turns the camera off at once, however long the connection takes to end", async () => {
    const { fake, engine, calls } = setup();
    await engine.useCamera(true);
    fake.engine.dispose = () => new Promise(() => undefined);
    void engine.dispose();
    assert.deepEqual(calls, ["camera closed"]);
  });

  it("shares the camera in place of the screen, and closes it with the conversation", async () => {
    const { engine, view, calls } = setup();
    const target = {
      monitor: PRIMARY,
      region: undefined
    };
    assert.equal(await view.source.capture(target), SCREEN_JPEG);
    assert.equal(await engine.useCamera(true), true);
    assert.equal(engine.isCameraShared, true);
    assert.equal(await view.source.capture(target), CAMERA_JPEG);
    await engine.dispose();
    assert.deepEqual(calls, ["camera closed"]);
  });
});
