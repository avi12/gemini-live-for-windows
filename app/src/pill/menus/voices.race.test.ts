import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const SOFT = {
  name: "Soft",
  description: "Gentle"
};

// Only the account has this one
const NOVA = {
  name: "Nova",
  description: "Bright"
};

const OFFLINE = "offline";

// A pill on no account, up and listening, that knows who signed in before. Google is answered by hand: for
// the public list, and for whether it still takes that sign-in
async function startedAskingByHand() {
  const world = createFakeWorld({
    engineKind: EngineKind.ANONYMOUS,
    hasApiKey: false
  });
  world.googleAccount = {
    name: "Avi Example",
    pictureUri: null
  };
  const engines: FakeEngine[] = [];
  const calls: string[] = [];
  const deps = createFakeDeps({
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
  const publicListed = Promise.withResolvers<void>();
  const signInChecked = Promise.withResolvers<boolean>();
  deps.voices.list = async ({ isOnAccount }) => {
    if (!isOnAccount) {
      await publicListed.promise;
    }

    return {
      choices: {
        voices: isOnAccount ? [SOFT, NOVA] : [SOFT],
        current: SOFT.name
      },
      isOutdated: world.isVoiceListOutdated
    };
  };
  deps.google.isSignedIn = () => signInChecked.promise;
  const controller = createPillController(deps);
  await controller.onTrigger(KeyTrigger.TAP);
  await settle();
  return {
    controller,
    world,
    engines,
    calls,
    publicListed,
    signInChecked
  };
}

describe("the voice card while Google is still answering", () => {
  it("keeps Live off the account for a voice it has without one, added to before the first list came", async () => {
    const { controller, world, publicListed, signInChecked } = await startedAskingByHand();
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await controller.apply({ kind: PillActionKind.ADD_VOICES });
    signInChecked.resolve(true);
    await settle();
    publicListed.resolve();
    await settle();
    assert.deepEqual(controller.view()?.voicePicker?.voices, [SOFT, NOVA]);

    await controller.apply({
      kind: PillActionKind.USE_VOICE,
      voice: SOFT.name
    });
    await settle();
    assert.equal(world.engineKind, EngineKind.ANONYMOUS);
  });

  it("starts the next conversation on no account when the pill was put away before the account answered", async () => {
    const { controller, engines, publicListed, signInChecked } = await startedAskingByHand();
    publicListed.resolve();
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await controller.apply({ kind: PillActionKind.ADD_VOICES });
    await controller.onTrigger(KeyTrigger.TAP);
    signInChecked.resolve(true);
    await settle();

    await controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual(
      engines.map(({ engine }) => engine.kind),
      [EngineKind.ANONYMOUS, EngineKind.ANONYMOUS]
    );
  });

  it("opens no sign-in window over a pill that was put away before Google refused the account", async () => {
    const { controller, calls, publicListed, signInChecked } = await startedAskingByHand();
    publicListed.resolve();
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await controller.apply({ kind: PillActionKind.ADD_VOICES });
    await controller.onTrigger(KeyTrigger.TAP);
    signInChecked.resolve(false);
    await settle();
    assert.ok(!calls.includes("signInGoogle"));
  });

  it("keeps no voice only the account has once the card is gone and Live stays on no account", async () => {
    const { controller, world, calls, publicListed, signInChecked } = await startedAskingByHand();
    publicListed.resolve();
    signInChecked.resolve(true);
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    // Confirm is pressed just as the Copilot key puts the pill away, and lands after it
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply({
      kind: PillActionKind.USE_VOICE,
      voice: NOVA.name
    });
    await settle();
    assert.equal(world.engineKind, EngineKind.ANONYMOUS);
    assert.ok(!calls.includes(`voices use ${NOVA.name}`));
  });

  it("says that a refresh failed to someone who asked while the card was refreshing by itself", async () => {
    const { controller, world, publicListed } = await startedAskingByHand();
    publicListed.resolve();
    world.isVoiceListOutdated = true;
    const google = Promise.withResolvers<void>();
    world.voicesAnswered = google.promise;
    await controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    assert.equal(controller.view()?.voicePicker?.isRefreshing, true);

    await controller.apply({ kind: PillActionKind.REFRESH_VOICES });
    google.reject(new Error(OFFLINE));
    await settle();
    assert.equal(controller.view()?.voicePicker?.isRefreshing, false);
    assert.equal(controller.view()?.voicePicker?.problem, OFFLINE);
  });
});
