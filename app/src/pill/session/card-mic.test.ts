import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

type Pill = Awaited<ReturnType<typeof started>>;

const ACCOUNT = {
  name: "Alex Example",
  pictureUri: null
};

function assertMic({ pill, isMuted, isLocked }: { pill: Pill; isMuted: boolean; isLocked: boolean }) {
  const view = pill.controller.view();
  assert.equal(view?.isMuted, isMuted);
  assert.equal(view.isMicLocked, isLocked);
  assert.equal(pill.engine.engine.isMuted, isMuted);
}

describe("the microphone while a card is open", () => {
  const cards = [
    {
      open: PillActionKind.OPEN_VOICES,
      close: PillActionKind.CLOSE_VOICES
    },
    {
      open: PillActionKind.OPEN_CONNECTION,
      close: PillActionKind.CLOSE_CONNECTION
    },
    {
      open: PillActionKind.OPEN_SIGN_IN_STEPS,
      close: PillActionKind.CLOSE_CONNECTION
    },
    {
      open: PillActionKind.ASK_FOR_KEY,
      close: PillActionKind.CLOSE_CONNECTION
    }
  ] as const;

  for (const { open, close } of cards) {
    it(`is shut and locked from ${open} to ${close}, whatever asks for it`, async () => {
      const pill = await started({ engineKind: EngineKind.ANONYMOUS });
      await pill.controller.apply({ kind: open });
      await settle();
      assertMic({
        pill,
        isMuted: true,
        isLocked: true
      });
      await pill.controller.apply({ kind: PillActionKind.MUTE });
      await pill.controller.onTrigger(KeyTrigger.HOLD_START);
      assertMic({
        pill,
        isMuted: true,
        isLocked: true
      });

      await pill.controller.apply({ kind: close });
      await settle();
      assertMic({
        pill,
        isMuted: false,
        isLocked: false
      });
    });
  }

  it("stays muted afterwards for someone who had muted it, with the button back", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    assertMic({
      pill,
      isMuted: true,
      isLocked: false
    });
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    assertMic({
      pill,
      isMuted: false,
      isLocked: false
    });
  });

  it("stays shut from one card to the next", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    const seen: boolean[] = [];
    pill.controller.subscribe(view => seen.push(view.isMuted));
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    assert.deepEqual([...new Set(seen)], [true]);
  });

  it("waits for Gemini to listen again when the card closes during a reconnection", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.RECONNECTING
    });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    assertMic({
      pill,
      isMuted: true,
      isLocked: false
    });
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    assertMic({
      pill,
      isMuted: false,
      isLocked: false
    });
  });

  it("stays shut through the move to the account that the voice card asked for", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.ADD_VOICES });
    await settle();
    report({
      listeners: pill.listeners.signedIn,
      value: ACCOUNT
    });
    await settle();
    assert.equal(pill.engines.length, 2);
    assertMic({
      pill,
      isMuted: true,
      isLocked: true
    });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    await settle();
    assertMic({
      pill,
      isMuted: false,
      isLocked: false
    });
  });

  it("opens with the conversation that going on with the account starts", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await pill.controller.apply({ kind: PillActionKind.CONTINUE_WITH_GOOGLE });
    await settle();
    assert.equal(pill.engines.length, 2);
    assertMic({
      pill,
      isMuted: false,
      isLocked: false
    });
  });

  it("is locked by the cards that open by themselves: a sign-in that ended, a missing key", async () => {
    const signedOut = await started();
    signedOut.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: AnonymousFailure.SIGN_IN_REQUIRED
    });
    await settle();
    assert.equal(signedOut.controller.view()?.isMicLocked, true);
    assert.equal(signedOut.controller.view()?.isMuted, true);

    const keyless = await started({
      engineKind: EngineKind.API_KEY,
      hasApiKey: false
    });
    assert.equal(keyless.controller.view()?.isMicLocked, true);
    assert.equal(keyless.controller.view()?.isMuted, true);
  });

  it("stays shut when Gemini listens again behind a card the person opened", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    assertMic({
      pill,
      isMuted: true,
      isLocked: true
    });
  });
});
