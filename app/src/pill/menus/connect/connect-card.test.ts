import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConnectionMethod, PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

describe("the sign-in step", () => {
  it("opens the sign-in step without the sign-in window", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    assert.equal(pill.calls.includes("signInGoogle"), false);
    assert.equal(pill.controller.view()?.isSigningIn, true);
  });

  it("shows who signed in and waits for them to continue before using Google", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: true
    });
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);

    const account = {
      name: "Avi Example",
      pictureUri: "https://lh3.googleusercontent.com/avi"
    };
    report({
      listeners: pill.listeners.signedIn,
      value: account
    });

    await settle();
    assert.deepEqual(pill.controller.view()?.googleAccount, account);
    assert.equal(pill.controller.view()?.isSigningIn, true);
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
  });

  it("moves to the Google engine and closes the step on Continue", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: true
    });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
    assert.equal(pill.controller.view()?.isSigningIn, false);
  });

  it("makes sign-in the way in use on Continue, also after the extension was", async () => {
    const pill = await started();
    pill.world.googleWay = ConnectionMethod.EXTENSION;
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_GOOGLE });
    await settle();
    assert.equal(pill.world.googleWay, ConnectionMethod.SIGN_IN);
  });

  it("opens the in-app Google sign-in window on request", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    assert.equal(pill.calls.includes("signInGoogle"), true);
    assert.equal(pill.controller.view()?.isSigningIn, true);
  });

  it("leaves the sign-in step on Back, and when the session arrives", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.CANCEL_SIGN_IN });
    assert.equal(pill.controller.view()?.isSigningIn, false);

    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    report({
      listeners: pill.listeners.extension,
      value: false
    });

    assert.equal(pill.controller.view()?.isSigningIn, false);
  });
});

describe("the connect card", () => {
  it("opens the one connect card from the settings menu, also when already signed in", async () => {
    const pill = await started();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
  });

  it("does not change what is in use by opening a way's steps", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    assert.equal(pill.world.googleWay, ConnectionMethod.SIGN_IN);
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.world.googleWay, ConnectionMethod.SIGN_IN);
  });

  it("keeps one way open at a time, whichever order they are pressed in", async () => {
    const opens = [
      { kind: PillActionKind.OPEN_SIGN_IN_STEPS },
      { kind: PillActionKind.OPEN_EXTENSION_STEPS },
      // The key engine is already chosen here, so the panel asks for the key this way
      { kind: PillActionKind.ASK_FOR_KEY }
    ] as const;
    const pill = await started();
    for (const first of opens) {
      // Pressing an open way again closes it: the panel does that, not these actions
      for (const second of opens.filter(other => other !== first)) {
        await pill.controller.apply(first);
        await settle();
        await pill.controller.apply(second);
        await settle();
        const view = pill.controller.view();
        const isOpen = [view?.isSigningIn, view?.extensionSetup !== null, view?.isKeyPromptShown];
        assert.equal(isOpen.filter(Boolean).length, 1);
      }
    }
  });

  it("tags the open way only once it is connected, and the tag follows the open one", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, null);

    pill.world.googleAccount = {
      name: "Avi Example",
      pictureUri: null
    };
    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.SIGN_IN);

    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, null);

    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.SIGN_IN);
  });

  it("lets a card the person opened be left with Back", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await settle();
    const opened = pill.controller.view();
    assert.equal(opened?.canLeaveConnection, true);

    await pill.controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    const left = pill.controller.view();
    assert.equal(left?.isExtensionNeeded, false);
    assert.equal(left?.canLeaveConnection, false);
  });

  it("has no Back on a card a missing session opened", async () => {
    const pill = await started();
    report({
      listeners: pill.listeners.extension,
      value: true
    });

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    assert.equal(pill.controller.view()?.canLeaveConnection, false);
  });

  it("ignores the need from a Google session winding down after a switch", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    report({
      listeners: pill.listeners.extension,
      value: true
    });

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
  });
});
