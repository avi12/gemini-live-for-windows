import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

const BEGIN = "tone listening";
const END = "tone stopped";

function tonesOf({ calls }: { calls: readonly string[] }) {
  return calls.filter(call => call.startsWith("tone "));
}

describe("the tones of a conversation", () => {
  it("play once as it begins to listen and once as it is put away", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    assert.deepEqual(tonesOf(pill), [BEGIN]);
    await pill.controller.onTrigger(KeyTrigger.TAP);
    assert.deepEqual(tonesOf(pill), [BEGIN, END]);
    await pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    assert.deepEqual(tonesOf(pill), [BEGIN, END, BEGIN]);
  });

  it("stay quiet while it reconnects, is muted, or a card is open", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    for (const status of [LiveStatus.CONNECTING, LiveStatus.LISTENING]) {
      pill.engine.emit({
        kind: LiveEventKind.STATUS,
        status
      });
    }
    for (const kind of [
      PillActionKind.MUTE,
      PillActionKind.MUTE,
      PillActionKind.OPEN_VOICES,
      PillActionKind.CLOSE_VOICES
    ] as const) {
      await pill.controller.apply({ kind });
      await settle();
    }
    assert.deepEqual(tonesOf(pill), [BEGIN]);
  });

  it("say that it stopped when it breaks off by itself, and not again when it is put away", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: "gone"
    });
    await pill.controller.apply({ kind: PillActionKind.END });
    assert.deepEqual(tonesOf(pill), [BEGIN, END]);
  });

  it("do not play for a start that never got to listen", async () => {
    const pill = createFakePill({ engineKind: EngineKind.ANONYMOUS });
    const gate = Promise.withResolvers<void>();
    pill.prepareNextEngine({ gate: gate.promise });
    const starting = pill.controller.onTrigger(KeyTrigger.TAP);
    await settle();
    await pill.controller.onTrigger(KeyTrigger.TAP);
    gate.resolve();
    await starting;
    assert.deepEqual(tonesOf(pill), []);
  });
});
