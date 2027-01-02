import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeyNotSealedError } from "@/core/settings/key-not-sealed-error.ts";
import { createPillController } from "@/pill/controller.ts";
import { KEY_NOT_SEALED_MESSAGE } from "@/pill/menus/connect/key-messages.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const KEY = "a-key";

// A pill on the Google account with no key yet. A key given counts at once, as the real settings have it,
// and is on the disk once `saved` resolves
async function startedSavingByHand() {
  const world = createFakeWorld({
    engineKind: EngineKind.GOOGLE,
    hasApiKey: false
  });
  const engines: FakeEngine[] = [];
  const logs: string[] = [];
  const deps = createFakeDeps({
    world,
    engines,
    calls: [],
    logs,
    listeners: createFakeListeners(),
    queue: {
      next: {}
    },
    isPackaged: true
  });
  const saved = Promise.withResolvers<void>();
  deps.settings.setApiKey = () => {
    world.hasApiKey = true;
    return saved.promise;
  };
  const controller = createPillController(deps);
  await controller.onTrigger(KeyTrigger.TAP);
  await settle();
  return {
    controller,
    world,
    engines,
    logs,
    saved
  };
}

describe("an accepted key that could not be saved", () => {
  // Windows refuses to replace settings.json while another program has it open
  it("is in use all the same when only the file could not be written, and the log says so", async () => {
    const { controller, world, logs, saved } = await startedSavingByHand();
    await controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    const submitting = controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: KEY
    });
    await settle();
    saved.reject(new Error("EPERM: operation not permitted, rename"));
    await submitting;
    await settle();
    assert.equal(controller.view()?.isKeyPromptShown, false);
    assert.equal(world.engineKind, EngineKind.API_KEY);
    assert.ok(logs.some(line => line.startsWith("saving the api key failed: EPERM")));
  });

  it("is refused with words in the box when Windows would not seal it, whatever key there was before", async () => {
    const { controller, world, saved } = await startedSavingByHand();
    await controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    const submitting = controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: KEY
    });
    await settle();
    saved.reject(new KeyNotSealedError(new Error("CryptProtectData failed with Windows error 13")));
    await submitting;
    await settle();
    const view = controller.view();
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(view?.isKeyAccepted, false);
    assert.equal(view?.keyError, KEY_NOT_SEALED_MESSAGE);
    assert.equal(world.engineKind, EngineKind.GOOGLE);
  });
});

describe("a key that is being saved", () => {
  it("does not take Live off the way picked meanwhile", async () => {
    const { controller, world, saved } = await startedSavingByHand();
    await controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    const submitting = controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: KEY
    });
    await settle();
    assert.equal(world.hasApiKey, true);

    await controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    saved.resolve();
    await submitting;
    await settle();
    assert.equal(world.engineKind, EngineKind.ANONYMOUS);
  });

  it("does not close the choices the person went back to", async () => {
    const { controller, world, saved } = await startedSavingByHand();
    await controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    const submitting = controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: KEY
    });
    await settle();
    await controller.apply({ kind: PillActionKind.CANCEL_KEY });
    saved.resolve();
    await submitting;
    await settle();
    assert.equal(controller.view()?.isConnectionOpen, true);
    assert.equal(world.engineKind, EngineKind.GOOGLE);
  });

  it("leaves the box and what the pill says alone when another key is typed meanwhile", async () => {
    const { controller, world, engines, saved } = await startedSavingByHand();
    await controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    engines.at(-1)?.emit({
      kind: LiveEventKind.ENDED,
      reason: "The connection dropped"
    });
    const submitting = controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: KEY
    });
    await settle();
    await controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "another-key"
    });
    saved.resolve();
    await submitting;
    await settle();
    assert.equal(controller.view()?.isKeyPromptShown, true);
    assert.equal(controller.view()?.statusDetail, "The connection dropped");
    assert.equal(world.engineKind, EngineKind.GOOGLE);
  });
});
