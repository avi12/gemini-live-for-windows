import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConnectionMethod, PillActionKind } from "@gemini-live/protocol/view";

import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

const ACCOUNT = {
  name: "Avi Example",
  pictureUri: "https://lh3.googleusercontent.com/avi"
};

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

    report({
      listeners: pill.listeners.signedIn,
      value: ACCOUNT
    });

    await settle();
    assert.deepEqual(pill.controller.view()?.googleAccount, ACCOUNT);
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

  it("stays on the step and says so when the sign-in window will not open, until it is asked for again", async () => {
    const pill = await started();
    pill.world.signInFailure = new Error("no browser");
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.isSigningIn, true);
    assert.match(pill.controller.view()?.signInProblem ?? "", /couldn't open/);

    pill.world.signInFailure = undefined;
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.isSigningIn, true);
    assert.equal(pill.controller.view()?.signInProblem, null);
  });

  it("says on the voice card that the sign-in window will not open, and offers it again", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.signInFailure = new Error("no browser");
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    const picker = pill.controller.view()?.voicePicker;
    assert.equal(picker?.isAdding, false);
    assert.match(picker.problem ?? "", /couldn't open/);
  });

  it("signs in from the voice card and goes on with the account, never leaving the card", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    const waiting = pill.controller.view();
    assert.equal(pill.calls.includes("signInGoogle"), true);
    assert.equal(waiting?.voicePicker?.isAdding, true);
    assert.equal(waiting.isSigningIn, false);
    assert.equal(waiting.isConnectionOpen, false);
    assert.equal(waiting.engine, EngineKind.ANONYMOUS);

    report({
      listeners: pill.listeners.signedIn,
      value: ACCOUNT
    });
    await settle();
    const added = pill.controller.view();
    // Heard over the account, but nothing is chosen yet
    assert.equal(pill.engine.engine.kind, EngineKind.GOOGLE);
    assert.equal(added?.engine, EngineKind.ANONYMOUS);
    assert.equal(added.voicePicker?.isTrial, true);
    assert.equal(added.voicePicker.isAdding, false);
    assert.equal(added.isConnectionOpen, false);
  });

  it("waits no more once the sign-in window is closed, and can be asked again", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    report({
      listeners: pill.listeners.signInClosed,
      value: undefined
    });
    await settle();
    const closed = pill.controller.view()?.voicePicker;
    assert.equal(closed?.isAdding, false);
    assert.equal(closed.problem, null);

    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    assert.equal(pill.controller.view()?.voicePicker?.isAdding, true);
  });

  it("only remembers who signed in when the voice card was closed meanwhile", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    report({
      listeners: pill.listeners.signedIn,
      value: ACCOUNT
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.engine, EngineKind.ANONYMOUS);
    assert.equal(view.voicePicker, null);
    assert.deepEqual(view.googleAccount, ACCOUNT);
  });

  it("says someone is signed in with no step open, until they disconnect", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    assert.equal(pill.controller.view()?.isSignedIn, false);

    pill.world.googleAccount = ACCOUNT;
    assert.equal(pill.controller.view()?.isSigningIn, false);
    assert.equal(pill.controller.view()?.isSignedIn, true);

    await pill.controller.apply({ kind: PillActionKind.DISCONNECT_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.isSignedIn, false);
  });

  it("adds the voices of the account signed in before at once, with no window", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    assert.equal(pill.calls.includes("signInGoogle"), false);
    assert.equal(pill.engine.engine.kind, EngineKind.GOOGLE);
    assert.notEqual(pill.controller.view()?.voicePicker, null);
    assert.equal(pill.controller.view()?.isConnectionOpen, false);
  });

  it("opens the window over the voice card when Google no longer takes the saved sign-in", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    pill.world.isSignInTaken = false;
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    const view = pill.controller.view();
    assert.equal(pill.calls.includes("signInGoogle"), true);
    assert.equal(view?.voicePicker?.isAdding, true);
    assert.equal(view.isSignedIn, false);
    assert.equal(view.isConnectionOpen, false);
    // The conversation with no account was never touched
    assert.equal(view.engine, EngineKind.ANONYMOUS);
    assert.equal(pill.engines.length, 1);
  });

  it("lists the voices of the account it goes on with, not those of no account", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    const lists = pill.calls.filter(call => call.startsWith("voices list"));
    assert.deepEqual(lists, ["voices list", "voices list account"]);
  });

  it("leaves a conversation that is not on the account running when it is disconnected", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    await pill.controller.apply({ kind: PillActionKind.DISCONNECT_GOOGLE });
    await settle();
    assert.equal(pill.engine.calls.disposed, 0);
    assert.equal(pill.engines.length, 1);
    assert.equal(pill.world.googleAccount, null);
  });

  it("starts the conversation again on the account just switched to, named or not", async () => {
    const pill = await started();
    pill.world.googleAccount = ACCOUNT;
    report({
      listeners: pill.listeners.signedIn,
      value: null
    });
    await settle();
    assert.equal(pill.engines[0]?.calls.disposed, 1);
    assert.equal(pill.engines.length, 2);
    assert.equal(pill.controller.view()?.googleAccount?.name, "Google account");
  });

  it("goes on without the voice list when the account was chosen on the Account card", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.engine, EngineKind.GOOGLE);
    assert.equal(pill.controller.view()?.voicePicker, null);
  });

  it("opens on signing in again when Google no longer takes the saved sign-in, then goes on", async () => {
    const pill = await started();
    pill.world.googleAccount = ACCOUNT;
    pill.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: AnonymousFailure.SIGN_IN_REQUIRED
    });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, true);
    assert.equal(pill.controller.view()?.isSigningIn, true);
    assert.equal(pill.controller.view()?.isSignedIn, false);
    // Nobody is named who is not signed in, and nothing of them is left for the next start to go by
    assert.equal(pill.controller.view()?.googleAccount, null);
    assert.match(pill.controller.view()?.signInProblem ?? "", /ended your sign-in/);
    assert.ok(pill.calls.includes("forgetGoogleSession"));
    // That would close a sign-in window that is up
    assert.ok(!pill.calls.includes("signOutGoogle"));

    report({
      listeners: pill.listeners.signedIn,
      value: ACCOUNT
    });
    await settle();
    assert.equal(pill.controller.view()?.isSignedIn, true);
    assert.equal(pill.controller.view()?.signInProblem, null);

    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_GOOGLE });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, false);
    assert.equal(pill.controller.view()?.isSigningIn, false);
    assert.equal(pill.engines.length, 2);
  });

  it("offers no sign-in that Google has ended, found out when the step is opened", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.googleAccount = ACCOUNT;
    pill.world.isSignInTaken = false;
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.isSigningIn, true);
    assert.equal(view.isSignedIn, false);
    assert.equal(view.googleAccount, null);
    assert.match(view.signInProblem ?? "", /ended your sign-in/);
    assert.equal(view.canLeaveConnection, true, "the card is still the person's to close");
    assert.equal(pill.engines.length, 1, "and the conversation with no account goes on");
    assert.equal(pill.engine.calls.disposed, 0);
  });

  it("stays on the sign-in step while the conversation behind it goes on", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    await settle();
    assert.equal(pill.controller.view()?.isSigningIn, true);
    assert.equal(pill.controller.view()?.canLeaveConnection, true);
  });

  it("leaves the sign-in step on Back, and when the sign-in step is dropped", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.CANCEL_SIGN_IN });
    assert.equal(pill.controller.view()?.isSigningIn, false);

    await pill.controller.apply({ kind: PillActionKind.SIGN_IN_GOOGLE });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.CANCEL_SIGN_IN });
    assert.equal(pill.controller.view()?.isSigningIn, false);
  });
});

describe("the connect card", () => {
  it("opens the one connect card from the settings menu, also when already signed in", async () => {
    const pill = await started();
    assert.equal(pill.controller.view()?.isConnectionOpen, false);
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, true);
  });

  it("keeps one way open at a time, whichever order they are pressed in", async () => {
    const opens = [
      { kind: PillActionKind.OPEN_SIGN_IN_STEPS },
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
        const isOpen = [view?.isSigningIn, view?.isKeyPromptShown];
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

    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.API_KEY);

    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await settle();
    assert.equal(pill.controller.view()?.activeMethod, ConnectionMethod.SIGN_IN);
  });

  for (const kind of [
    PillActionKind.OPEN_CONNECTION,
    PillActionKind.OPEN_SIGN_IN_STEPS,
    PillActionKind.ASK_FOR_KEY
  ] as const) {
    it(`never shows with the voice card, whichever opens last (${kind})`, async () => {
      const pill = await started({ engineKind: EngineKind.ANONYMOUS });
      await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
      await settle();
      await pill.controller.apply({ kind });
      await settle();
      assert.equal(pill.controller.view()?.voicePicker, null);

      await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
      await settle();
      const view = pill.controller.view();
      assert.notEqual(view?.voicePicker, null);
      assert.equal(view?.isConnectionOpen, false);
      assert.equal(view.isSigningIn, false);
      assert.equal(view.isKeyPromptShown, false);
    });
  }

  it("lets a card the person opened be left with Back", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await settle();
    const opened = pill.controller.view();
    assert.equal(opened?.canLeaveConnection, true);

    await pill.controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    const left = pill.controller.view();
    assert.equal(left?.isConnectionOpen, false);
    assert.equal(left?.canLeaveConnection, false);
  });
});
