import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { GlowMode, PillActionKind } from "@gemini-live/protocol/view";
import type { PillView } from "@gemini-live/protocol/view";

import { pauseForRobotCheck, resetRobotCheckPause } from "@/anonymous/robot-check-pause.ts";
import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { expectedView, LISTENING, started } from "@/pill/testing/expected-view.ts";
import { DESK, HEADSET, LOUDSPEAKER } from "@/pill/testing/fake-deps.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

describe("starting a conversation", () => {
  it("shows the pill listening, unmuted and shared, on a tap", async () => {
    const pill = await started();
    assert.deepEqual(pill.controller.view(), expectedView(LISTENING));
    assert.equal(pill.engine.calls.started, 1);
    assert.equal(pill.engine.engine.isMuted, false);
    assert.deepEqual(pill.calls.slice(3), ["settle", "cover 1", "tone listening"]);
  });

  it("shows Connecting, the microphone still shut, until the engine is up", async () => {
    const pill = createFakePill();
    const gate = Promise.withResolvers<void>();
    pill.prepareNextEngine({ gate: gate.promise });
    void pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        status: LiveStatus.CONNECTING,
        isShown: true,
        isMuted: true,
        sharedDisplay: PRIMARY.deviceName,
        microphones: [HEADSET, DESK],
        speakers: [LOUDSPEAKER]
      })
    );
    gate.resolve();
    await settle();
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("follows voice levels instead of breathing when the engine reports them", async () => {
    const pill = createFakePill();
    pill.prepareNextEngine({ reportsLevels: true });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.equal(pill.controller.view()?.glow.mode, GlowMode.REST);
    pill.engine.emit({
      kind: LiveEventKind.LEVEL,
      rms: 0.011_22,
      isUser: false
    });
    await settle();
    assert.deepEqual(pill.controller.view()?.glow, {
      mode: GlowMode.LEVEL,
      level: 0.5,
      isUser: false
    });
  });

  it("starts on the active display", async () => {
    const pill = createFakePill();
    pill.world.active = SECONDARY;
    await pill.controller.onTrigger(KeyTrigger.HOLD_START);
    await settle();
    assert.equal(pill.controller.view()?.sharedDisplay, SECONDARY.deviceName);
  });

  it("starts no second one beside the one that runs", async () => {
    const pill = await started();
    await pill.controller.startOn(SECONDARY);
    await settle();
    assert.equal(pill.engines.length, 1);
    assert.equal(pill.controller.view()?.sharedDisplay, PRIMARY.deviceName);
  });

  it("clears the last session's captions", async () => {
    const pill = await started();
    pill.engine.emit({
      kind: LiveEventKind.TRANSCRIPT,
      text: "old",
      isUser: true
    });
    await pill.controller.apply({ kind: PillActionKind.END });
    await settle();
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual(pill.controller.view()?.lines, []);
  });
});

describe("a new session after muting", () => {
  it("opens its microphone on a tap once Gemini listens, not while connecting", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    const seen: boolean[] = [];
    pill.controller.subscribe(view => seen.push(view.isMuted));
    seen.length = 0;
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual([...new Set(seen)], [true, false]);
    assert.equal(pill.engine.engine.isMuted, false);
  });

  it("is unmuted by a hold", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await pill.controller.onTrigger(KeyTrigger.HOLD_START);
    await settle();
    assert.equal(pill.controller.view()?.isMuted, false);
    assert.equal(pill.engine.engine.isMuted, false);
  });
});

describe("the pill with no conversation in it", () => {
  afterEach(resetRobotCheckPause);

  it("never says it listens from one conversation to the next", async () => {
    const pill = await started();
    const seen: PillView[] = [];
    pill.controller.subscribe(view => seen.push(view));
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    assert.equal(seen.at(-1)?.status, LiveStatus.LISTENING);
    for (const { status, sharedDisplay } of seen) {
      assert.ok(status !== LiveStatus.LISTENING || sharedDisplay !== null);
    }
  });

  it("says why when a conversation cannot even be made, and a tap tries again", async () => {
    const pill = createFakePill();
    pill.prepareNextEngine({ unmakeable: new Error("No audio worker") });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.equal(pill.controller.view()?.status, LiveStatus.STOPPED);
    assert.equal(pill.controller.view()?.statusDetail, "No audio worker");
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("goes on with an engine that could not be saved", async () => {
    const pill = await started();
    pill.world.saveFailure = new Error("The disk is full");
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    await settle();
    assert.equal(pill.engine.engine.kind, EngineKind.ANONYMOUS);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
    assert.ok(pill.logs.includes("saving the engine failed: The disk is full"));
  });

  it("still says why Live is paused after a look at the voices", async () => {
    pauseForRobotCheck();
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    const paused = pill.controller.view();
    assert.equal(paused?.status, LiveStatus.NEEDS_SETUP);
    assert.notEqual(paused.statusDetail, "");
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    assert.equal(pill.controller.view()?.status, paused.status);
    assert.equal(pill.controller.view()?.statusDetail, paused.statusDetail);
  });

  it("still says why it stopped while a key is typed, and after the key prompt is left", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    pill.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: "The connection dropped"
    });
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "typed"
    });
    await settle();
    assert.equal(pill.controller.view()?.isKeyAccepted, true);
    await pill.controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    assert.equal(pill.controller.view()?.status, LiveStatus.STOPPED);
    assert.equal(pill.controller.view()?.statusDetail, "The connection dropped");
  });

  it("keeps the reason for its tool tip once the ways to connect are left", async () => {
    pauseForRobotCheck();
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    const reason = pill.controller.view()?.statusDetail;
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.CLOSE_CONNECTION });
    assert.notEqual(reason, "");
    assert.equal(pill.controller.view()?.statusDetail, reason);
  });

  it("is not left connecting when something breaks on the way to a conversation", async () => {
    const pill = createFakePill();
    const { displays } = pill.world;
    Object.defineProperty(pill.world, "displays", {
      configurable: true,
      get() {
        throw new Error("The displays cannot be read");
      }
    });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.equal(pill.controller.view()?.status, LiveStatus.STOPPED);
    assert.equal(pill.controller.view()?.statusDetail, "The displays cannot be read");
    Object.defineProperty(pill.world, "displays", { value: displays });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("keeps the words it had as it fades out, also with the key prompt open", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.equal(pill.controller.view()?.isShown, false);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });
});

describe("switching engines", () => {
  it("restarts an open pill on the new engine", async () => {
    const pill = await started();
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    assert.equal(pill.engines.length, 2);
    assert.equal(pill.engines[0]?.calls.disposed, 1);
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        ...LISTENING,
        engine: EngineKind.API_KEY
      })
    );
  });

  it("only saves the choice when the pill is closed", async () => {
    const pill = createFakePill();
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    assert.equal(pill.engines.length, 0);
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
    assert.equal(pill.controller.view()?.isShown, false);
  });

  it("does nothing for the engine already chosen", async () => {
    const pill = await started();
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.GOOGLE
    });
    await settle();
    assert.equal(pill.engines.length, 1);
  });

  it("drops the connect card when leaving Google", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, true);
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, false);
  });
});
