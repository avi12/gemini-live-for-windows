import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { CameraProblem, PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

describe("muting", () => {
  it("toggles the tracked state", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    assert.equal(pill.controller.view()?.isMuted, true);
    await pill.controller.apply({ kind: PillActionKind.MUTE });
    assert.equal(pill.controller.view()?.isMuted, false);
  });
});

describe("the camera", () => {
  it("shares and unshares on the Google engine", async () => {
    const pill = await started();
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.equal(pill.controller.view()?.isCameraShared, true);
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: false
    });
    await settle();
    assert.equal(pill.controller.view()?.isCameraShared, false);
  });

  it("says camera access is off when Windows denies it, opens its settings, and closes the note", async () => {
    const pill = await started();
    const fake = pill.engines.at(-1);
    assert.ok(fake);
    fake.cameraControl.isOpenable = false;
    pill.world.isCameraAccessDenied = true;
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.equal(pill.controller.view()?.isCameraShared, false);
    assert.deepEqual(pill.controller.view()?.cameraProblem, {
      kind: CameraProblem.ACCESS_DENIED,
      appName: null
    });
    await pill.controller.apply({ kind: PillActionKind.OPEN_CAMERA_SETTINGS });
    assert.equal(pill.calls.at(-1), "openCameraSettings");
    await pill.controller.apply({ kind: PillActionKind.CLOSE_CAMERA_PROBLEM });
    assert.equal(pill.controller.view()?.cameraProblem, null);
  });

  it("says the camera is unavailable when it fails with access on, and clears it once it works", async () => {
    const pill = await started();
    const fake = pill.engines.at(-1);
    assert.ok(fake);
    fake.cameraControl.isOpenable = false;
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.deepEqual(pill.controller.view()?.cameraProblem, {
      kind: CameraProblem.UNAVAILABLE,
      appName: null
    });
    fake.cameraControl.isOpenable = true;
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.equal(pill.controller.view()?.cameraProblem, null);
  });

  it("names the app using the camera when Windows' record shows one", async () => {
    const pill = await started();
    const fake = pill.engines.at(-1);
    assert.ok(fake);
    fake.cameraControl.isOpenable = false;
    pill.world.cameraUsers = ["AutoDarkModeSvc"];
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.deepEqual(pill.controller.view()?.cameraProblem, {
      kind: CameraProblem.IN_USE,
      appName: "AutoDarkModeSvc"
    });
  });

  it("says nothing about the camera of a conversation that was replaced while it opened", async () => {
    const pill = await started();
    const { cameraControl } = pill.engine;
    const camera = Promise.withResolvers<void>();
    cameraControl.isOpenable = false;
    cameraControl.answered = camera.promise;
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    await settle();
    camera.resolve();
    await settle();
    assert.equal(pill.engines.length, 2);
    assert.equal(pill.controller.view()?.cameraProblem, null);
  });

  it("leaves the camera alone on the API key engine, and logs why", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.equal(pill.controller.view()?.isCameraShared, false);
    assert.equal(pill.logs.at(-1), "Camera sharing needs the Gemini subscription engine");
  });

  it("leaves the camera alone with no session running, and logs why", async () => {
    const pill = createFakePill();
    await pill.controller.apply({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
    await settle();
    assert.equal(pill.controller.view()?.isCameraShared, false);
    assert.equal(pill.logs.at(-1), "Camera sharing needs a running session");
  });
});
