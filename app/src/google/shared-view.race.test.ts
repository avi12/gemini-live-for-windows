import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import type { WebcamPort } from "@/google/ports.ts";
import { createSharedView } from "@/google/shared-view.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const A_MINUTE = 60_000;

// A view whose camera opens when the test says so, if ever
function setup() {
  const opening = Promise.withResolvers<WebcamPort>();
  let closings = 0;
  const view = createSharedView({
    media: {
      readScreenText: () => Promise.resolve(undefined),
      openWebcam: () => opening.promise
    },
    screen: {
      capture: () => Promise.reject(new Error("unused"))
    },
    log: {
      write: () => undefined
    }
  });

  function open() {
    opening.resolve({
      grab: () => undefined,
      dispose() {
        closings += 1;
        return Promise.resolve();
      }
    });
  }

  return {
    view,
    open,
    closings: () => closings
  };
}

describe("a conversation put away while its camera is being opened", () => {
  it("does not keep the next one from starting, though its driver never answers", async context => {
    const pill = await started();
    const { view } = setup();
    void view.useCamera(true);
    // The camera is on its way by the time the key is pressed
    await settle();
    pill.engine.engine.dispose = () => view.close();

    context.mock.timers.enable({ apis: ["setTimeout"] });
    void pill.controller.onTrigger(KeyTrigger.TAP);
    void pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    context.mock.timers.tick(A_MINUTE);
    await settle();
    await settle();
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
    assert.equal(pill.engines.length, 2);
  });

  it("has the camera turned off once it comes, and never shares it", async () => {
    const { view, open, closings } = setup();
    const switched = view.useCamera(true);
    await settle();
    await view.close();
    open();
    assert.equal(await switched, false);
    assert.equal(view.isUsingCamera, false);
    assert.equal(closings(), 1);
  });

  it("opens none for a switch that was still waiting its turn", async () => {
    const { view, open, closings } = setup();
    const switches = [view.useCamera(true), view.useCamera(false), view.useCamera(true)];
    await settle();
    await view.close();
    open();
    assert.deepEqual(await Promise.all(switches), [false, false, false]);
    assert.equal(closings(), 1);
  });
});
