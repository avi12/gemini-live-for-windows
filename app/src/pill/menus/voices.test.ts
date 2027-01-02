import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const SOFT = {
  name: "Soft",
  description: "Gentle"
};

const LOUD = {
  name: "Loud",
  description: "Strong"
};

async function openedCard(engineKind: EngineKind) {
  const pill = await started({
    engineKind
  });
  pill.world.voices = {
    voices: [SOFT],
    current: SOFT.name
  };
  await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
  await settle();
  return pill;
}

describe("the voice card", () => {
  for (const engineKind of [EngineKind.ANONYMOUS, EngineKind.GOOGLE]) {
    it(`lists, plays and keeps a voice on ${engineKind}, playing nothing unasked`, async () => {
      const pill = await openedCard(engineKind);
      assert.deepEqual(pill.controller.view()?.voicePicker?.voices, [SOFT]);
      assert.ok(!pill.calls.includes("voices preview Soft"));
      await pill.controller.apply({
        kind: PillActionKind.SELECT_VOICE,
        voice: SOFT.name
      });
      await pill.controller.apply({
        kind: PillActionKind.USE_VOICE,
        voice: SOFT.name
      });
      await settle();
      assert.equal(pill.controller.view()?.voicePicker, null);
      assert.deepEqual(
        pill.calls.filter(call => call.startsWith("voices ")),
        [
          engineKind === EngineKind.GOOGLE ? "voices list account" : "voices list",
          "voices preview Soft",
          "voices use Soft",
          "voices close"
        ]
      );
    });
  }

  it("starts Live again on the voice that is kept, when it stopped behind the card", async () => {
    const pill = await openedCard(EngineKind.GOOGLE);
    pill.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: "The connection dropped"
    });
    await settle();
    assert.equal(pill.controller.view()?.status, LiveStatus.STOPPED);

    await pill.controller.apply({
      kind: PillActionKind.USE_VOICE,
      voice: SOFT.name
    });
    await settle();
    assert.equal(pill.engines.length, 2, "another conversation is made");
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("leaves Live stopped when the card is left with no voice kept", async () => {
    const pill = await openedCard(EngineKind.GOOGLE);
    pill.engine.emit({
      kind: LiveEventKind.ENDED,
      reason: "The connection dropped"
    });
    await settle();
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    await settle();
    assert.equal(pill.engines.length, 1);
    assert.equal(pill.controller.view()?.status, LiveStatus.STOPPED);
  });

  it("fetches the voices again on request, keeping the one marked while it is still offered", async () => {
    const pill = await openedCard(EngineKind.ANONYMOUS);
    assert.ok(!pill.calls.includes("voices refetch"));
    pill.world.voices = {
      voices: [LOUD, SOFT],
      current: LOUD.name
    };
    const google = Promise.withResolvers<void>();
    pill.world.voicesAnswered = google.promise;
    await pill.controller.apply({ kind: PillActionKind.REFRESH_VOICES });
    await pill.controller.apply({ kind: PillActionKind.REFRESH_VOICES });
    await settle();
    assert.equal(pill.controller.view()?.voicePicker?.isRefreshing, true);
    assert.deepEqual(pill.controller.view()?.voicePicker?.voices, [SOFT]);
    // A second press while Google is asked does not ask again
    assert.equal(pill.calls.filter(call => call === "voices refetch").length, 1);
    google.resolve();
    await settle();
    const picker = pill.controller.view()?.voicePicker;
    assert.deepEqual(picker?.voices, [LOUD, SOFT]);
    assert.equal(picker.shown, SOFT.name);
    assert.equal(picker.isRefreshing, false);

    pill.world.voices = {
      voices: [LOUD],
      current: LOUD.name
    };
    await pill.controller.apply({ kind: PillActionKind.REFRESH_VOICES });
    await settle();
    assert.equal(pill.controller.view()?.voicePicker?.shown, LOUD.name);
  });

  it("fetches an outdated list again by itself, with the last one up", async () => {
    const pill = await started({ engineKind: EngineKind.ANONYMOUS });
    pill.world.isVoiceListOutdated = true;
    pill.world.voices = {
      voices: [SOFT],
      current: SOFT.name
    };
    await pill.controller.apply({ kind: PillActionKind.OPEN_VOICES });
    await settle();
    assert.equal(pill.calls.filter(call => call === "voices refetch").length, 1);
  });

  it("keeps the mark on a voice pressed again while it plays, until the second sample falls silent", async () => {
    const pill = await openedCard(EngineKind.ANONYMOUS);
    const samples = [Promise.withResolvers<void>(), Promise.withResolvers<void>()] as const;
    for (const { promise } of samples) {
      pill.world.sampleSilent = promise;
      await pill.controller.apply({
        kind: PillActionKind.PREVIEW_VOICE,
        voice: SOFT.name
      });
    }

    // The first one is cut short by the second
    samples[0].resolve();
    await settle();
    assert.equal(pill.controller.view()?.voicePicker?.playing, SOFT.name);
    samples[1].resolve();
    await settle();
    assert.equal(pill.controller.view()?.voicePicker?.playing, null);
  });

  it("keeps the conversation running through a change of voice", async () => {
    const pill = await openedCard(EngineKind.ANONYMOUS);
    await pill.controller.apply({
      kind: PillActionKind.USE_VOICE,
      voice: SOFT.name
    });
    await settle();
    assert.equal(pill.engines.length, 1);
  });
});
