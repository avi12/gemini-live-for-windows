import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { createPreviousApp } from "@/pill/host/previous-app.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

// What another press, or the world, does while a conversation is still on its way out or in. Every
// promise is settled by hand, so each test plays exactly one order of events.

// The key box asks for the focus as soon as it shows (KeyPanel.svelte)
const TAKE_FOCUS = {
  kind: PillActionKind.SET_FOCUSABLE,
  isFocusable: true
} as const;

// A conversation that takes its time to go, as one does that waits for its socket to close
function letGoSlowly({ engine, calls }: FakeEngine) {
  const gone = Promise.withResolvers<void>();
  engine.dispose = () => {
    calls.disposed += 1;
    return gone.promise;
  };
  return gone;
}

// A pill whose saves of the engine and whose waits end only when the test says so
function createHeldPill({ engineKind, hasApiKey = true }: { engineKind: EngineKind; hasApiKey?: boolean }) {
  const world = createFakeWorld({
    engineKind,
    hasApiKey
  });
  const engines: FakeEngine[] = [];
  const calls: string[] = [];
  const saves: PromiseWithResolvers<void>[] = [];
  const waits: PromiseWithResolvers<void>[] = [];
  const fakes = createFakeDeps({
    world,
    engines,
    calls,
    logs: [],
    listeners: createFakeListeners(),
    queue: {
      next: {}
    },
    isPackaged: true
  });

  function hold(held: PromiseWithResolvers<void>[]) {
    const next = Promise.withResolvers<void>();
    held.push(next);
    return next.promise;
  }

  // In use at once, and saved later, as the real settings do it
  fakes.settings.setEngine = kind => {
    world.engineKind = kind;
    return hold(saves);
  };
  const deps: PillDeps = {
    ...fakes,
    delay: () => hold(waits)
  };
  return {
    world,
    engines,
    calls,
    saves,
    waits,
    deps
  };
}

function settleAll(held: readonly PromiseWithResolvers<void>[]) {
  for (const { resolve } of held) {
    resolve();
  }
}

describe("a conversation started while the last one is still going", () => {
  it("waits until the last one is gone, however quickly the key is tapped", async () => {
    const pill = await started();
    const gone = letGoSlowly(pill.engine);
    void pill.controller.onTrigger(KeyTrigger.TAP);
    void pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    const countMeanwhile = pill.engines.length;
    gone.resolve();
    await settle();
    assert.equal(countMeanwhile, 1, "a second conversation was made beside the one still going");
    assert.equal(pill.engines.length, 2);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("still waits for the first one once another has been let go of after it", async () => {
    const pill = await started();
    const gone = letGoSlowly(pill.engine);
    void pill.controller.onTrigger(KeyTrigger.TAP);
    void pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    const isMadeMeanwhile = pill.engines.some(({ engine }) => engine.kind === EngineKind.API_KEY);
    gone.resolve();
    await settle();
    assert.equal(isMadeMeanwhile, false, "the switch forgot the first conversation, which is still going");
    assert.equal(pill.engine.engine.kind, EngineKind.API_KEY);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("starts on a display that is there when the last one's was unplugged meanwhile", async () => {
    const pill = createFakePill();
    pill.world.active = SECONDARY;
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    const gone = letGoSlowly(pill.engine);
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    pill.world.displays = [PRIMARY];
    pill.world.active = PRIMARY;
    for (const listener of pill.listeners.displays) {
      listener();
    }

    gone.resolve();
    await settle();
    assert.equal(pill.engine.engine.kind, EngineKind.API_KEY);
    assert.equal(pill.controller.view()?.pillDisplay, PRIMARY.deviceName, "the pill is on a display that is gone");
    assert.equal(pill.engine.engine.monitor.deviceName, PRIMARY.deviceName);
  });
});

describe("a conversation started while the engine is being saved", () => {
  it("waits for the engine chosen last, not only for the one chosen first", async () => {
    const pill = createHeldPill({ engineKind: EngineKind.ANONYMOUS });
    const controller = createPillController(pill.deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.GOOGLE
    });
    await settle();
    await controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    const [first] = pill.saves;
    first?.resolve();
    await settle();
    const countMeanwhile = pill.engines.length;
    settleAll(pill.saves);
    await settle();
    assert.equal(pill.saves.length, 2);
    assert.equal(countMeanwhile, 1, "it started while the newest choice was still being saved");
    assert.equal(pill.engines.at(-1)?.engine.kind, EngineKind.ANONYMOUS);
    assert.equal(controller.view()?.status, LiveStatus.LISTENING);
  });

  it("waits for it after two quick taps too", async () => {
    const pill = createHeldPill({ engineKind: EngineKind.GOOGLE });
    const controller = createPillController(pill.deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    void controller.onTrigger(KeyTrigger.TAP);
    void controller.onTrigger(KeyTrigger.TAP);
    await settle();
    const countMeanwhile = pill.engines.length;
    settleAll(pill.saves);
    await settle();
    assert.equal(countMeanwhile, 1, "the tap started it while the choice was still being saved");
    assert.equal(pill.engines.at(-1)?.engine.kind, EngineKind.ANONYMOUS);
    assert.equal(controller.view()?.status, LiveStatus.LISTENING);
  });
});

describe("the focus of the key box", () => {
  it("is not taken back by the pill that was put away just before", async () => {
    const pill = createHeldPill({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    const controller = createPillController(pill.deps);
    await controller.onTrigger(KeyTrigger.TAP);
    // Back at the ways, the box is gone, so the next start shows it anew
    await controller.apply({ kind: PillActionKind.CANCEL_KEY });
    await controller.apply({ kind: PillActionKind.END });
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply(TAKE_FOCUS);
    settleAll(pill.waits);
    await settle();
    assert.equal(controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.calls.at(-1), "bringToFront", "the app underneath took the focus from the key box");
  });

  it("is not taken back once Windows has settled after the pill came up", async () => {
    const pill = createHeldPill({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    const { deps } = pill;
    const controller = createPillController({
      ...deps,
      previousApp: createPreviousApp({
        window: deps.window,
        delay: milliseconds => deps.delay(milliseconds)
      })
    });
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply(TAKE_FOCUS);
    settleAll(pill.waits);
    await settle();
    assert.equal(controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.calls.at(-1), "bringToFront", "the app underneath took the focus from the key box");
  });
});
