import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

describe("closing the connect card", () => {
  it("stays while the conversation behind it reconnects: the person opened it", async () => {
    const pill = await started();
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, true);
  });

  it("closes on the way already in use, which is an answer too", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({ kind: PillActionKind.OPEN_SIGN_IN_STEPS });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.ANONYMOUS
    });
    await settle();
    assert.equal(pill.controller.view()?.isConnectionOpen, false);
    assert.equal(pill.engines.length, 1);
  });

  it("only asks for a key when there is none, with the conversation going on", async () => {
    const pill = await started({ hasApiKey: false });
    await pill.controller.apply({ kind: PillActionKind.OPEN_CONNECTION });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.engine, EngineKind.GOOGLE);
    assert.equal(view?.status, LiveStatus.LISTENING);
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(pill.engines.length, 1);
  });
});
