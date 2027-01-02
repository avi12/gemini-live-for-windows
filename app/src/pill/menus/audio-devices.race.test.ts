import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillNamed } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld, DESK, HEADSET } from "@/pill/testing/fake-deps.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

// A pill whose microphones are listed by hand: every asking waits for its own answer
function pillListingByHand() {
  const listeners = createFakeListeners();
  const deps = createFakeDeps({
    world: createFakeWorld({
      engineKind: EngineKind.ANONYMOUS,
      hasApiKey: false
    }),
    engines: [],
    calls: [],
    logs: [],
    listeners,
    queue: {
      next: {}
    },
    isPackaged: true
  });
  const asked: PromiseWithResolvers<readonly PillNamed[]>[] = [];
  deps.microphones.list = () => {
    const answer = Promise.withResolvers<readonly PillNamed[]>();
    asked.push(answer);
    return answer.promise;
  };
  return {
    controller: createPillController(deps),
    listeners,
    asked
  };
}

describe("microphones listed twice at once", () => {
  it("shows the newest list, though the one asked for before it is answered last", async () => {
    const { controller, listeners, asked } = pillListingByHand();
    // A headset with a dongle comes off in two steps, and Windows reports each
    for (const value of [PeripheralKind.MICROPHONE, PeripheralKind.MICROPHONE]) {
      report({
        listeners: listeners.peripherals,
        value
      });
    }

    const [before, after] = asked;
    after?.resolve([DESK]);
    await settle();
    before?.resolve([HEADSET, DESK]);
    await settle();
    assert.deepEqual(controller.view()?.microphones, [DESK]);
  });
});

describe("a microphone picked while settings.json cannot be written", () => {
  // Windows refuses to replace a file another program has open (a virus scanner, a backup)
  it("is the one the running conversation hears, as it is the one the menu marks", async () => {
    const world = createFakeWorld({
      engineKind: EngineKind.ANONYMOUS,
      hasApiKey: false
    });
    const calls: string[] = [];
    const deps = createFakeDeps({
      world,
      engines: [],
      calls,
      logs: [],
      listeners: createFakeListeners(),
      queue: {
        next: {}
      },
      isPackaged: true
    });
    // As the real port does it: in the live settings at once, and then the file fails
    deps.settings.setMicrophoneId = id => {
      world.microphoneId = id;
      return Promise.reject(new Error("EPERM: operation not permitted, rename"));
    };
    const controller = createPillController(deps);
    await controller.onTrigger(KeyTrigger.TAP);
    await settle();
    const picking = controller.apply({
      kind: PillActionKind.SET_MICROPHONE,
      microphoneId: DESK.id
    });
    await assert.rejects(picking, /EPERM/u);
    assert.equal(controller.view()?.microphoneId, DESK.id);
    assert.equal(
      calls.findLast(call => call.startsWith("selectMicrophone")),
      `selectMicrophone ${DESK.id}`
    );
  });
});
