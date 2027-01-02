import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

describe("signing in for more voices", () => {
  it("leaves the next conversation on no account when the pill was put away before it was done", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    assert.ok(pill.calls.includes("signInGoogle"));
    await pill.controller.onTrigger(KeyTrigger.TAP);
    report({
      listeners: pill.listeners.signedIn,
      value: {
        name: "Avi Example",
        pictureUri: null
      }
    });
    await settle();

    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual(
      pill.engines.map(({ engine }) => engine.kind),
      [EngineKind.ANONYMOUS, EngineKind.ANONYMOUS]
    );
  });
});

describe("asking Google whether it still takes the saved sign-in", () => {
  const signedInBefore = {
    name: "Avi Example",
    pictureUri: null
  };
  const signedInSince = {
    name: "Dana Example",
    pictureUri: null
  };

  async function openedStep() {
    const world = createFakeWorld({
      engineKind: EngineKind.ANONYMOUS,
      hasApiKey: false
    });
    world.googleAccount = signedInBefore;
    const listeners = createFakeListeners();
    const deps = createFakeDeps({
      world,
      engines: [],
      calls: [],
      logs: [],
      listeners,
      queue: {
        next: {}
      },
      isPackaged: true
    });
    const answer = Promise.withResolvers<boolean>();
    deps.google.isSignedIn = () => answer.promise;
    const controller = createPillController(deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    return {
      world,
      listeners,
      controller,
      answer
    };
  }

  it("keeps whoever signed in before the answer about the last one came", async () => {
    const { world, listeners, controller, answer } = await openedStep();
    report({
      listeners: listeners.signedIn,
      value: signedInSince
    });
    answer.resolve(false);
    await settle();
    assert.equal(world.googleAccount, signedInSince);
    assert.equal(controller.view()?.signInProblem, null);
  });

  it("keeps the sign-in when Google can't be asked", async () => {
    const { world, controller, answer } = await openedStep();
    answer.reject(new Error("no network"));
    await settle();
    assert.equal(world.googleAccount, signedInBefore);
    assert.equal(controller.view()?.isSignedIn, true);
  });

  it("opens no card that was closed before the answer came", async () => {
    const { world, controller, answer } = await openedStep();
    await controller.apply({ kind: PillActionKind.CANCEL_SIGN_IN });
    await controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    answer.resolve(false);
    await settle();
    assert.equal(controller.view()?.isConnectionOpen, false);
    assert.equal(world.googleAccount, null);
  });
});

describe("disconnecting the Google account", () => {
  it("stops offering the account at once, while its browser is still being emptied", async () => {
    const world = createFakeWorld({
      engineKind: EngineKind.ANONYMOUS,
      hasApiKey: false
    });
    world.googleAccount = {
      name: "Avi Example",
      pictureUri: null
    };
    const deps = createFakeDeps({
      world,
      engines: [],
      calls: [],
      logs: [],
      listeners: createFakeListeners(),
      queue: {
        next: {}
      },
      isPackaged: true
    });
    // The real one waits for the browser to let go of its files, trying again for seconds
    const emptied = Promise.withResolvers<void>();
    deps.google.signOut = () => emptied.promise;
    const controller = createPillController(deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    assert.equal(controller.view()?.isSignedIn, true);

    const disconnecting = controller.apply({ kind: PillActionKind.DISCONNECT_GOOGLE });
    await settle();
    const isOfferedMeanwhile = controller.view()?.isSignedIn;
    emptied.resolve();
    await disconnecting;
    assert.equal(controller.view()?.isSignedIn, false);
    assert.equal(isOfferedMeanwhile, false);
  });
});
