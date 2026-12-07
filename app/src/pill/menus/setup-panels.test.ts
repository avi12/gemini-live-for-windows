import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConnectionMethod, PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeyFailure } from "@/live/api/check-api-key.ts";
import { KEY_FAILURE_MESSAGE } from "@/pill/menus/key-messages.ts";
import { expectedView, LISTENING, started } from "@/pill/testing/expected-view.ts";
import { DESK, FAKE_EXTENSION_SETUP, HEADSET } from "@/pill/testing/fake-deps.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

describe("the API key prompt", () => {
  it("asks first when the engine needs a key and there is none", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    assert.equal(pill.engines.length, 0);
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        status: LiveStatus.NEEDS_SETUP,
        engine: EngineKind.API_KEY,
        isShown: true,
        isKeyPromptShown: true,
        isFocusable: true,
        activeMethod: null,
        microphones: [HEADSET, DESK]
      })
    );
  });

  it("saves a submitted key, hides the prompt and starts over", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-secret"
    });
    await settle();
    assert.equal(pill.calls.includes("setApiKey AIza-secret"), true);
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        ...LISTENING,
        engine: EngineKind.API_KEY
      })
    );
    assert.equal(pill.engine.engine.kind, EngineKind.API_KEY);
  });

  it("checks the key with Gemini Live before saving it", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-secret"
    });
    await settle();
    const calls = pill.calls.filter(call => call.endsWith("AIza-secret"));
    assert.deepEqual(calls, ["checkApiKey AIza-secret", "setApiKey AIza-secret"]);
  });

  it("keeps a key Gemini Live refuses out of the settings and says why in the box", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    pill.world.keyCheck = {
      isUsable: false,
      failure: KeyFailure.REFUSED,
      detail: "Setup rejected: API key not valid"
    };
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-wrong"
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(pill.calls.includes("setApiKey AIza-wrong"), false);
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(view?.isCheckingKey, false);
    assert.equal(view?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.REFUSED]);
    assert.equal(view?.activeMethod, null);
  });

  it("checks the key as it is typed, with no press of Done, and saves nothing", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    pill.world.keyCheck = {
      isUsable: false,
      failure: KeyFailure.REFUSED,
      detail: "Setup rejected: API key not valid"
    };
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.REFUSED]);
    assert.equal(pill.controller.view()?.isKeyAccepted, false);
    pill.world.keyCheck = { isUsable: true };
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed-right"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.controller.view()?.isKeyAccepted, true);
    assert.equal(
      pill.calls.some(call => call.startsWith("setApiKey")),
      false
    );
  });

  it("clears the answer when the box is emptied", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    pill.world.keyCheck = {
      isUsable: false,
      failure: KeyFailure.REFUSED,
      detail: "Setup rejected: API key not valid"
    };
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed"
    });
    await settle();
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "  "
    });
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.controller.view()?.isCheckingKey, false);
  });

  it("says it could not reach Gemini when the check cannot, and clears the note on a new try", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    pill.world.keyCheck = {
      isUsable: false,
      failure: KeyFailure.UNREACHABLE,
      detail: "Could not reach the Live API"
    };
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-offline"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.UNREACHABLE]);
    pill.world.keyCheck = { isUsable: true };
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-online"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.calls.includes("setApiKey AIza-online"), true);
  });

  it("goes back to the choices when cancelled, leaving the engine as it is", async () => {
    const pill = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    await pill.controller.apply({ kind: PillActionKind.CANCEL_KEY });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.isKeyPromptShown, false);
    assert.equal(view?.isExtensionNeeded, true);
    assert.equal(view?.engine, EngineKind.API_KEY);
  });

  it("keeps the current key and engine when cancelled with a key saved", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
    assert.equal(pill.controller.view()?.isFocusable, true);
    await pill.controller.apply({ kind: PillActionKind.CANCEL_KEY });
    await settle();
    assert.equal(pill.controller.view()?.isKeyPromptShown, false);
    assert.equal(pill.controller.view()?.isFocusable, false);
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
    assert.equal(pill.engines.length, 1);
  });

  it("stays focusable while the prompt waits, whatever the window asks", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    await pill.controller.apply({
      kind: PillActionKind.SET_FOCUSABLE,
      isFocusable: false
    });
    assert.equal(pill.controller.view()?.isFocusable, true);
  });
});

// A first run with no extension: a tap shows the pill, the Google engine waits for the browser's
// session (its start held), and the extension panel with its steps is up
async function inSetup({ hasApiKey = true }: { hasApiKey?: boolean } = {}) {
  const pill = createFakePill({ hasApiKey });
  const gate = Promise.withResolvers<void>();
  pill.prepareNextEngine({ gate: gate.promise });
  void pill.controller.onTrigger(KeyTrigger.TAP);
  await settle();
  for (const listener of pill.listeners.extension) {
    listener(true);
  }

  await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
  await settle();
  return Object.assign(pill, { gate });
}

describe("no Chromium browser", () => {
  function reportChromium({ pill, isInstalled }: { pill: Awaited<ReturnType<typeof started>>; isInstalled: boolean }) {
    for (const listener of pill.listeners.chromium) {
      listener(isInstalled);
    }
  }

  it("asks for a key or a browser when the last one goes, and won't open the extension's steps", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    reportChromium({
      pill,
      isInstalled: false
    });
    assert.equal(pill.controller.view()?.isChromiumMissing, true);
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    assert.equal(pill.controller.view()?.extensionSetup, null);
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("offers the extension again once a browser is installed", async () => {
    const pill = await started();
    reportChromium({
      pill,
      isInstalled: false
    });
    reportChromium({
      pill,
      isInstalled: true
    });
    assert.equal(pill.controller.view()?.isChromiumMissing, false);
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("leaves the API key engine alone", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    reportChromium({
      pill,
      isInstalled: false
    });
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
  });
});

describe("the extension steps", () => {
  it("shows the steps after connecting, and hides them once it is no longer needed", async () => {
    const pill = await started();
    for (const listener of pill.listeners.extension) {
      listener(true);
    }

    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    assert.equal(pill.calls.includes("beginExtensionSetup"), true);
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    await settle();
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    for (const listener of pill.listeners.extension) {
      listener(false);
    }

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("opens only the steps, not the browser's page, when the sideload row is pressed", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.calls.includes("beginExtensionSetup (no page)"), true);
    assert.equal(pill.calls.includes("beginExtensionSetup"), false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("keeps one way open at a time: the extension steps close the key box, and the key box the steps", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.isKeyPromptShown, false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("opens the steps from the menu while connected, and closes them on request", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.deepEqual(pill.controller.view()?.extensionSetup, FAKE_EXTENSION_SETUP);
    await pill.controller.apply({ kind: PillActionKind.CLOSE_EXTENSION_STEPS });
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("puts copying the folder's path first while a screen reader runs, also one that starts later", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.CONNECT_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup?.isPathFirst, false);
    pill.world.isScreenReaderOn = true;
    for (const listener of pill.listeners.screenReader) {
      listener();
    }

    await settle();
    assert.equal(pill.controller.view()?.extensionSetup?.isPathFirst, true);
  });

  it("shows the pill and the extension panel on a first-run tap while the extension is missing", async () => {
    const pill = await inSetup();
    const view = pill.controller.view();
    assert.equal(view?.isShown, true);
    assert.equal(view?.isExtensionNeeded, true);
    assert.deepEqual(view?.extensionSetup, FAKE_EXTENSION_SETUP);
  });

  it("closes the setup once Gemini listens, back to the transcript", async () => {
    const pill = await inSetup();
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    pill.gate.resolve();
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.status, LiveStatus.LISTENING);
    assert.equal(view?.isExtensionNeeded, false);
    assert.equal(view?.extensionSetup, null);
    assert.equal(view?.isKeyPromptShown, false);
  });

  it("closes the setup when the engine reports listening", async () => {
    const pill = await inSetup();
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
    assert.equal(pill.controller.view()?.extensionSetup, null);
  });

  it("asks for a key and drops the extension steps when switched to the API key from the setup", async () => {
    const pill = await inSetup({ hasApiKey: false });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.engine, EngineKind.API_KEY);
    assert.equal(view?.status, LiveStatus.NEEDS_SETUP);
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(view?.isExtensionNeeded, false);
    assert.equal(view?.extensionSetup, null);
  });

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
    for (const listener of pill.listeners.signedIn) {
      listener(account);
    }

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
    for (const listener of pill.listeners.extension) {
      listener(false);
    }

    assert.equal(pill.controller.view()?.isSigningIn, false);
  });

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

  it("remembers the extension only once it has connected", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    for (const listener of pill.listeners.extension) {
      listener(false);
    }

    await settle();
    assert.equal(pill.world.googleWay, ConnectionMethod.EXTENSION);
  });

  it("counts the extension as in use only while its link is there", async () => {
    const pill = await started();
    pill.world.googleWay = ConnectionMethod.EXTENSION;
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, null);

    for (const listener of pill.listeners.extensionLink) {
      listener(true);
    }

    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.EXTENSION);

    for (const listener of pill.listeners.extensionLink) {
      listener(false);
    }

    assert.equal(pill.controller.view()?.activeMethod, null);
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

  it("closes the extension steps and continues when an extension connects while they are open", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.notEqual(pill.controller.view()?.extensionSetup, null);

    for (const listener of pill.listeners.extensionLink) {
      listener(true);
    }

    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
    assert.equal(pill.world.googleWay, ConnectionMethod.EXTENSION);
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
  });

  it("offers to continue on steps opened with the extension already linked, and a second browser connecting is no change while they are closed", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    for (const listener of pill.listeners.extensionLink) {
      listener(true);
    }

    await settle();
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
    await pill.controller.apply({ kind: PillActionKind.OPEN_EXTENSION_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.isExtensionLinked, true);
    assert.notEqual(pill.controller.view()?.extensionSetup, null);

    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_EXTENSION });
    await settle();
    assert.equal(pill.controller.view()?.extensionSetup, null);
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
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
    for (const listener of pill.listeners.extension) {
      listener(true);
    }

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, true);
    assert.equal(pill.controller.view()?.canLeaveConnection, false);
  });

  it("ignores the need from a Google session winding down after a switch", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    for (const listener of pill.listeners.extension) {
      listener(true);
    }

    await settle();
    assert.equal(pill.controller.view()?.isExtensionNeeded, false);
  });
});
