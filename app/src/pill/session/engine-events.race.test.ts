import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

describe("a connection that drops while the engine still starts", () => {
  // The API key engine opens its connection first and the microphone after it, which takes a moment. Its
  // connection may drop in that moment, and it says so.
  it("is not said to listen, nor is the microphone opened, until it is back", async () => {
    const pill = createFakePill({ engineKind: EngineKind.API_KEY });
    const audioOpened = Promise.withResolvers<void>();
    pill.prepareNextEngine({ gate: audioOpened.promise });
    void pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.RECONNECTING
    });
    audioOpened.resolve();
    await settle();
    const meanwhile = pill.controller.view();
    const isMutedMeanwhile = pill.engine.engine.isMuted;
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: LiveStatus.LISTENING
    });
    await settle();
    assert.equal(meanwhile?.status, LiveStatus.RECONNECTING);
    assert.equal(isMutedMeanwhile, true);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
    assert.equal(pill.engine.engine.isMuted, false);
  });
});
