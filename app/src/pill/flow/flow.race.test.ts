import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const VOICE = {
  name: "Soft",
  description: ""
};

// A pill whose key is saved only when the test says so
function createPillSavingKey() {
  const world = createFakeWorld({
    engineKind: EngineKind.ANONYMOUS,
    hasApiKey: false
  });
  world.voices = {
    voices: [VOICE],
    current: VOICE.name
  };
  const engines: FakeEngine[] = [];
  const fakes = createFakeDeps({
    world,
    engines,
    calls: [],
    logs: [],
    listeners: createFakeListeners(),
    queue: {
      next: {}
    },
    isPackaged: true
  });
  const keySaved = Promise.withResolvers<void>();
  // Known at once, and written to the disk later, as the real settings do it
  fakes.settings.setApiKey = () => {
    world.hasApiKey = true;
    return keySaved.promise;
  };
  return {
    engines,
    keySaved,
    controller: createPillController(fakes)
  };
}

async function submittedKey() {
  const pill = createPillSavingKey();
  await pill.controller.onTrigger(KeyTrigger.TAP);
  await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
  void pill.controller.apply({
    kind: PillActionKind.SUBMIT_KEY,
    key: "key"
  });
  await settle();
  return pill;
}

describe("a key still being saved", () => {
  it("does not undo the way picked meanwhile", async () => {
    const { controller, engines, keySaved } = await submittedKey();
    await controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    keySaved.resolve();
    await settle();
    assert.equal(controller.view()?.engine, EngineKind.ANONYMOUS, "the key took over from the way picked after it");
    assert.equal(engines.at(-1)?.engine.kind, EngineKind.ANONYMOUS);
  });

  it("does not close the voice card opened meanwhile", async () => {
    const { controller, keySaved } = await submittedKey();
    await controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    keySaved.resolve();
    await settle();
    assert.notEqual(controller.view()?.voicePicker, null, "the voice card was taken away");
  });
});
