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
import type { PageTokens } from "@/anonymous/session/tokens.ts";
import { EngineKind } from "@/contracts/live-engine.ts";
import { createGoogleEngine } from "@/google/engine/google-engine.ts";
import { createSharedView } from "@/google/shared-view.ts";
import { createGeminiAsker, type GeminiAsker } from "@/google/text/ask-gemini.ts";
import { createFakeAudio, createFakeScreen, flush, TEST_MONITOR } from "@/live/fakes.ts";

const TICK_MS = 150;
const TURNS_PER_TICK = 4;
// The request has settled, and Gemini is still given time to answer it
const SETTLED_MS = 1500;
// Past the settling of a request and the longest wait for Gemini to finish
const DETOUR_MS = 30_000;

const DELETE_MEETING = "Delete my meeting tomorrow.";
const FIND_LINK = "Find me the link to the otter page.";
// How the server ends a connection
const CLOSE = ["close"];
const REPLY_DONE = messageBody(["1", [null, null, []]]);

const ANSWER = {
  text: "Done.",
  links: [],
  conversationId: "c_answer"
};

const TOKENS: PageTokens = {
  host: "https://live.test",
  apiKey: "KEY",
  serverToken: "TOK",
  speechKey: undefined,
  requestToken: "AT",
  buildLabel: undefined,
  pageSession: undefined
};

async function settle() {
  for (let turn = 0; turn < TURNS_PER_TICK; turn += 1) {
    await flush();
  }
}

async function pass(durationMs: number) {
  for (let passed = 0; passed < durationMs; passed += TICK_MS) {
    mock.timers.tick(TICK_MS);
    await settle();
  }
}

// What the server says, by docs/live-transcript-wire.md: the person's words so far, the same once they
// are final, which closes them, and a piece of Gemini's words
function personSays(text: string) {
  return messageBody(["1", null, null, null, null, null, null, [[text]]]);
}

function personSaid(text: string) {
  return messageBody(["1", null, null, null, null, null, null, [null, [text]]]);
}

function geminiSays(text: string) {
  return messageBody(["1", [null, null, null, null, null, [text, []]]]);
}

// The Google engine over the real connection to Live, with the network in the test's hands
async function startOnWire({ ask }: { ask: GeminiAsker }) {
  const wire = createFakeWire();
  const screen = createFakeScreen([new Uint8Array([1])]).source;
  const view = createSharedView({
    media: {
      readScreenText: () => Promise.resolve(undefined),
      openWebcam: () => Promise.reject(new Error("no camera"))
    },
    screen,
    log: {
      write: () => undefined
    }
  });
  const live = createAnonymousEngine({
    kind: EngineKind.GOOGLE,
    monitor: TEST_MONITOR,
    audio: createFakeAudio().audio,
    screen: view.source,
    log: () => undefined,
    session: {
      fetch: wire.fetch,
      tokens: createFakeTokens().provider,
      createDecoder: createFakeDecoder().factory
    }
  });
  const engine = createGoogleEngine({
    live: {
      ...live,
      // The answer is said and gone on with at once: neither matters here
      playSample: () => Promise.resolve(),
      continueIn: () => Promise.resolve()
    },
    ask,
    voice: () => null,
    view,
    log: {
      write: () => undefined
    }
  });
  const starting = engine.start();
  await settle();
  let arrayId = 1;

  async function serve(payload: unknown) {
    wire.serve(frameDownlink([[arrayId, payload]]));
    arrayId += 1;
    await settle();
  }

  // The server ends the connection, and the next one goes on
  async function reconnect() {
    await serve(CLOSE);
    await pass(SETTLED_MS);
    arrayId = 1;
    await serve(STARTED_PAYLOAD);
  }

  await serve(STARTED_PAYLOAD);
  await starting;
  return {
    engine,
    serve,
    reconnect
  };
}

function createAskLog() {
  const prompts: string[] = [];

  function ask({ prompt }: Parameters<GeminiAsker>[0]) {
    prompts.push(prompt);
    return Promise.resolve(ANSWER);
  }

  return {
    prompts,
    ask
  };
}

describe("the Google engine, with things happening at once", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout", "setInterval", "Date"] }));
  afterEach(() => mock.timers.reset());

  it("answers both of two requests made before Gemini says a word", async () => {
    const { prompts, ask } = createAskLog();
    const { engine, serve } = await startOnWire({ ask });
    await serve(personSaid(DELETE_MEETING));
    await pass(SETTLED_MS);
    await serve(personSaid(FIND_LINK));
    await pass(DETOUR_MS);
    await engine.dispose();
    const [first, second = ""] = prompts;
    assert.equal(first, DELETE_MEETING);
    assert.ok(second.startsWith(FIND_LINK));
  });

  it("does a request once, though its final words come late and a little different", async () => {
    const { prompts, ask } = createAskLog();
    const { engine, serve } = await startOnWire({ ask });
    await serve(personSays("create an event tomorrow at 5"));
    await pass(SETTLED_MS);
    await serve(geminiSays("Let me see."));
    await serve(personSaid("Create an event tomorrow at five."));
    await pass(DETOUR_MS);
    await engine.dispose();
    assert.equal(prompts.length, 1);
  });

  it("answers each request made while another is being answered, in the order they came", async () => {
    const { prompts, ask } = createAskLog();
    const { engine, serve } = await startOnWire({ ask });
    await serve(personSaid(DELETE_MEETING));
    await pass(SETTLED_MS);
    await serve(personSaid("Remind me to call Dana."));
    await serve(personSaid("How are you?"));
    await serve(personSaid("Create an event tomorrow at five."));
    await pass(DETOUR_MS);
    await engine.dispose();
    assert.deepEqual(prompts, [DELETE_MEETING, "Remind me to call Dana.", "Create an event tomorrow at five."]);
  });

  it("asks once, with the last of its words, for a request still revised while Gemini speaks", async () => {
    const { prompts, ask } = createAskLog();
    const { engine, serve } = await startOnWire({ ask });
    await serve(personSays("create an event tomorrow at 5"));
    await pass(SETTLED_MS);
    await serve(geminiSays("Let me see."));
    await serve(personSays("create an event tomorrow at five"));
    await serve(personSaid("Create an event tomorrow at five with Dana."));
    await pass(DETOUR_MS);
    await engine.dispose();
    assert.deepEqual(prompts, ["Create an event tomorrow at five with Dana."]);
  });

  it("asks with a request's own words, though its connection was dropped before they were final", async () => {
    const { prompts, ask } = createAskLog();
    const { engine, serve, reconnect } = await startOnWire({ ask });
    // Only a connection that has answered once is taken over when it drops
    await serve(geminiSays("Hello."));
    await serve(REPLY_DONE);
    await serve(personSays(DELETE_MEETING));
    await reconnect();
    await serve(personSays("And how are you today?"));
    await pass(DETOUR_MS);
    await engine.dispose();
    assert.deepEqual(prompts, [DELETE_MEETING]);
  });

  it("asks nothing of Google once the conversation is over, though the page was still being read", async () => {
    const page = Promise.withResolvers<PageTokens>();
    const sent: string[] = [];
    const { engine, serve } = await startOnWire({
      ask: createGeminiAsker({
        tokens: {
          get: () => page.promise,
          clear: () => undefined
        },
        fetch(address) {
          sent.push(address);
          return Promise.resolve(new Response(""));
        }
      })
    });
    await serve(personSaid(DELETE_MEETING));
    await pass(DETOUR_MS);
    await engine.dispose();
    page.resolve(TOKENS);
    await settle();
    assert.deepEqual(sent, []);
  });
});
