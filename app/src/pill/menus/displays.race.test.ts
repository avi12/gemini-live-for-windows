import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

describe("the displays while the conversation starts again", () => {
  it("shares the one picked while the last conversation was let go", async () => {
    const pill = await started();
    const gone = Promise.withResolvers<void>();
    pill.engine.engine.dispose = () => gone.promise;
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    await settle();
    assert.equal(pill.controller.isRunning, false);

    await pill.controller.apply({
      kind: PillActionKind.SHARE,
      displayId: SECONDARY.deviceName
    });
    gone.resolve();
    await settle();
    assert.equal(pill.engines.length, 2);
    assert.equal(pill.controller.view()?.sharedDisplay, SECONDARY.deviceName);
  });
});
