import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { EngineKind, type LiveEvent, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { type GlicHostEvent, GlicHostEventKind } from "@/google/glic/glic-events.ts";
import type { ToolRunner } from "@/google/glic/glic-tools.ts";
import type { MediaPort } from "@/google/ports.ts";
import { createSharedView } from "@/google/shared-view.ts";

import { createGoogleEngine } from "./google-engine.ts";

const MONITOR = {
  deviceName: "D1",
  index: 1,
  isPrimary: true,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  workRight: 100,
  workBottom: 100,
  refreshRateHertz: 60
};

const PARTIAL_PAUSE_MS = 500;
const SETTLED_MS = 1200;
const DETOUR_MS = 6000;
const LONG_DETOUR_MS = 8000;
const QUIET_MS = 2000;
const REFUSAL_INDEX = 7;

const media: MediaPort = {
  grab: async () => undefined,
  readScreenText: async () => undefined,
  foregroundTitle: () => undefined,
  async openWebcam() {
    throw new Error("no camera");
  }
};

function setup() {
  const hostListeners: ((event: GlicHostEvent) => void)[] = [];
  const muted: boolean[] = [];
  const actions: string[] = [];
  const lights: boolean[] = [];
  const hushes: boolean[] = [];
  const tools: { run: ToolRunner | undefined } = { run: undefined };
  const calls = {
    starts: 0,
    stops: 0,
    muted,
    actions,
    lights,
    hushes
  };
  const engine = createGoogleEngine({
    host: {
      isActive: true,
      onEvent(listener) {
        hostListeners.push(listener);
        return () => undefined;
      },
      async start() {
        calls.starts += 1;
      },
      async stop() {
        calls.stops += 1;
      },
      async setMuted(isMuted) {
        calls.muted.push(isMuted);
      },
      async hushVoice(isHushed) {
        calls.hushes.push(isHushed);
      },
      handleTools(runner) {
        tools.run = runner;
        return () => undefined;
      },
      async runAction(prompt) {
        calls.actions.push(prompt);
        return {
          text: "answer",
          links: [
            {
              title: "Doc",
              url: "https://doc"
            }
          ]
        };
      }
    },
    home: {
      async setLights(isOn) {
        calls.lights.push(isOn);
        return `lights ${isOn}`;
      }
    },
    view: createSharedView({
      media,
      pageText: {
        read: async () => undefined
      },
      monitor: MONITOR,
      log: {
        write: () => undefined
      }
    }),
    log: {
      write: () => undefined
    },
    now: () => Date.now()
  });
  const events: LiveEvent[] = [];
  engine.onEvent(event => events.push(event));
  function hostSays(event: GlicHostEvent) {
    for (const listener of hostListeners) {
      listener(event);
    }
  }
  return {
    engine,
    events,
    calls,
    tools,
    user: (text: string, index = 0) =>
      hostSays({
        kind: GlicHostEventKind.CAPTION,
        text,
        isUser: true,
        index
      }),
    gemini: (text: string, index = 1) =>
      hostSays({
        kind: GlicHostEventKind.CAPTION,
        text,
        isUser: false,
        index
      }),
    hostSays
  };
}

// Lets the awaited steps of a detour run between clock ticks
async function advance(durationMs: number) {
  const step = 150;
  for (let elapsed = 0; elapsed < durationMs; elapsed += step) {
    mock.timers.tick(step);
    await new Promise<void>(resolve => setImmediate(resolve));
  }
}

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
});

afterEach(() => {
  mock.timers.reset();
});

describe("the engine contract", () => {
  test("is the Google engine, with the levels the page reads", () => {
    const { engine, events, hostSays } = setup();
    assert.equal(engine.kind, EngineKind.GOOGLE);
    assert.equal(engine.reportsLevels, true);
    hostSays({
      kind: GlicHostEventKind.LEVEL,
      rms: 0.4,
      isUser: false
    });
    assert.deepEqual(events, [
      {
        kind: LiveEventKind.LEVEL,
        rms: 0.4,
        isUser: false
      }
    ]);
  });

  test("mute, share and region go to the host and the shared view", () => {
    const { engine, calls } = setup();
    engine.isMuted = true;
    assert.deepEqual(calls.muted, [true]);
    engine.region = {
      x: 1,
      y: 2,
      width: 3,
      height: 4
    };
    engine.share({
      ...MONITOR,
      deviceName: "D2",
      index: 2
    });
    assert.equal(engine.monitor.deviceName, "D2");
    assert.equal(engine.region, undefined);
  });

  test("maps the host's state, captions and failure", () => {
    const { events, hostSays, gemini } = setup();
    hostSays({
      kind: GlicHostEventKind.STATE,
      isListening: true
    });
    hostSays({
      kind: GlicHostEventKind.NOTICE,
      notice: "Reconnecting to Google…"
    });
    gemini(String.raw`It is 17\.3 degrees`);
    hostSays({
      kind: GlicHostEventKind.FAILED,
      message: "boom"
    });
    assert.deepEqual(events, [
      {
        kind: LiveEventKind.STATUS,
        status: LiveStatus.LISTENING
      },
      {
        kind: LiveEventKind.STATUS,
        status: "Reconnecting to Google…"
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        text: "It is 17.3 degrees",
        isUser: false
      },
      {
        kind: LiveEventKind.ENDED,
        reason: "boom"
      }
    ]);
  });

  test("tells the controller when the extension is needed", () => {
    const { engine, hostSays } = setup();
    const needed: boolean[] = [];
    engine.onExtensionNeeded(isNeeded => needed.push(isNeeded));
    hostSays({
      kind: GlicHostEventKind.EXTENSION_NEEDED,
      isNeeded: true
    });
    assert.deepEqual(needed, [true]);
  });

  test("dispose stops the host", async () => {
    const { engine, calls } = setup();
    await engine.dispose();
    assert.equal(calls.stops, 1);
  });
});

describe("detours", () => {
  test("a lights command goes to Home once the utterance settles", async () => {
    const { user, calls, events } = setup();
    user("turn off");
    await advance(PARTIAL_PAUSE_MS);
    user("turn off the lights");
    await advance(SETTLED_MS);
    assert.deepEqual(calls.lights, [false]);
    assert.ok(events.some(event => event.kind === LiveEventKind.TRANSCRIPT && event.text === "lights false"));
    assert.deepEqual(events.at(-1), {
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
  });

  test("an app request waits for Gemini to finish, asks the text path and resumes Live", async () => {
    const { user, gemini, calls, events } = setup();
    user("add a meeting for tomorrow");
    await advance(SETTLED_MS);
    gemini("Sure, adding it");
    await advance(DETOUR_MS);
    assert.deepEqual(calls.actions, ["add a meeting for tomorrow"]);
    assert.equal(calls.starts, 1);
    assert.ok(events.some(event => event.kind === LiveEventKind.STATUS && event.status === "Checking Calendar…"));
    assert.ok(events.some(event => event.kind === LiveEventKind.LINKS && event.links[0]?.uri === "https://doc"));
  });

  test("Gemini's refusal triggers the detour even when the request was not recognized up front", async () => {
    const { user, gemini, calls } = setup();
    user("what is on my agenda");
    gemini("I can't access your calendar", REFUSAL_INDEX);
    await advance(LONG_DETOUR_MS);
    assert.equal(calls.actions.length, 1);
  });

  test("the same request is not handled twice", async () => {
    const { user, gemini, calls } = setup();
    user("send me a link about cats");
    await advance(SETTLED_MS);
    gemini("I can't browse the internet", REFUSAL_INDEX);
    await advance(LONG_DETOUR_MS);
    assert.equal(calls.actions.length, 1);
  });

  test("Gemini's refusal of lights the app switched is silenced and dropped", async () => {
    const { user, gemini, calls, events } = setup();
    user("turn on the PC lights");
    await advance(SETTLED_MS);
    gemini("I don't have the ability to control your PC hardware or lighting");
    await advance(QUIET_MS);
    assert.deepEqual(calls.lights, [true]);
    assert.deepEqual(calls.hushes, [true]);
    assert.ok(!events.some(event => event.kind === LiveEventKind.TRANSCRIPT && event.text.includes("ability")));
    assert.ok(events.some(event => event.kind === LiveEventKind.TRANSCRIPT && event.text === "lights true"));
    user("thanks", 2);
    assert.deepEqual(calls.hushes, [true, false]);
  });

  test("a reply that does not refuse is let through and the voice restored", async () => {
    const { user, gemini, calls, events } = setup();
    user("turn on the PC lights");
    await advance(SETTLED_MS);
    gemini("Sure, the lights are on now");
    assert.deepEqual(calls.hushes, [true, false]);
    assert.ok(
      events.some(event => event.kind === LiveEventKind.TRANSCRIPT && event.text === "Sure, the lights are on now")
    );
  });

  test("the model's tool call switches the lights once, without the detour's line", async () => {
    const { user, tools, calls, events } = setup();
    user("turn on the PC lights");
    const result = await tools.run?.({
      name: "set_home_device",
      args: JSON.stringify({
        device: "PC lights",
        on: true
      })
    });
    await advance(SETTLED_MS);
    assert.deepEqual(result, {
      ok: true,
      note: "lights true"
    });
    assert.deepEqual(calls.lights, [true]);
    assert.ok(!events.some(event => event.kind === LiveEventKind.TRANSCRIPT && event.text === "lights true"));
  });

  test("chatter Live can answer is left alone", async () => {
    const { user, calls } = setup();
    user("how are you today");
    await advance(QUIET_MS);
    assert.equal(calls.actions.length + calls.lights.length, 0);
  });
});
