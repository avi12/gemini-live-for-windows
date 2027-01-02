import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

describe("a camera that would not open", () => {
  it("is not complained about once the person went back to their screen", async () => {
    const engines: FakeEngine[] = [];
    const deps = createFakeDeps({
      world: createFakeWorld({
        engineKind: EngineKind.GOOGLE,
        hasApiKey: false
      }),
      engines,
      calls: [],
      logs: [],
      listeners: createFakeListeners(),
      queue: {
        next: {}
      },
      isPackaged: true
    });
    // Windows' record of who uses the camera is read by a program of its own, which takes a moment
    const record = Promise.withResolvers<string[]>();
    deps.cameraAccess.usersNow = () => record.promise;
    const controller = createPillController(deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await settle();
    const [fake] = engines;
    assert.ok(fake);
    fake.cameraControl.isOpenable = false;

    // "Your camera", then "Your screen" while the camera is still being opened
    for (const isOn of [true, false]) {
      await controller.apply({
        kind: PillActionKind.SET_CAMERA,
        isOn
      });
    }

    await settle();
    assert.equal(controller.view()?.cameraProblem, null);

    record.resolve(["Zoom"]);
    await settle();
    assert.equal(controller.view()?.cameraProblem, null);
  });
});
