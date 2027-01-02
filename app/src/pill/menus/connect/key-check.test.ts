import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyFailure } from "@/live/api/check-api-key.ts";
import { KEY_FAILURE_MESSAGE } from "@/pill/menus/connect/key-messages.ts";
import { expectedView, LISTENING, started } from "@/pill/testing/expected-view.ts";
import { DESK, HEADSET, LOUDSPEAKER } from "@/pill/testing/fake-deps.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const REFUSED_CHECK = {
  isUsable: false,
  failure: KeyFailure.REFUSED,
  detail: "Setup rejected: API key not valid"
} as const;

// A tap on the key engine before any key was given: the prompt is up and waits
function startedWithoutKey() {
  return started({
    engineKind: EngineKind.API_KEY,
    hasApiKey: false
  });
}

describe("the API key prompt", () => {
  it("asks first when the engine needs a key and there is none", async () => {
    const pill = await startedWithoutKey();
    assert.equal(pill.engines.length, 0);
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        status: LiveStatus.NEEDS_SETUP,
        engine: EngineKind.API_KEY,
        isShown: true,
        isMuted: true,
        isMicLocked: true,
        isConnectionOpen: true,
        isKeyPromptShown: true,
        isFocusable: true,
        activeMethod: null,
        microphones: [HEADSET, DESK],
        speakers: [LOUDSPEAKER]
      })
    );
  });

  it("saves a submitted key, hides the prompt and starts over", async () => {
    const pill = await startedWithoutKey();
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-secret"
    });
    await settle();
    assert.equal(pill.calls.includes("setApiKey AIza-secret"), true);
    assert.deepEqual(
      pill.controller.view(),
      expectedView({
        ...LISTENING,
        engine: EngineKind.API_KEY
      })
    );
    assert.equal(pill.engine.engine.kind, EngineKind.API_KEY);
  });

  it("checks the key with Gemini Live before saving it", async () => {
    const pill = await startedWithoutKey();
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-secret"
    });
    await settle();
    const calls = pill.calls.filter(call => call.endsWith("AIza-secret"));
    assert.deepEqual(calls, ["checkApiKey AIza-secret", "setApiKey AIza-secret"]);
  });

  it("keeps a key Gemini Live refuses out of the settings and says why in the box", async () => {
    const pill = await startedWithoutKey();
    pill.world.keyCheck = REFUSED_CHECK;
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-wrong"
    });
    await settle();
    const view = pill.controller.view();
    assert.equal(pill.calls.includes("setApiKey AIza-wrong"), false);
    assert.equal(view?.isKeyPromptShown, true);
    assert.equal(view?.isCheckingKey, false);
    assert.equal(view?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.REFUSED]);
    assert.equal(view?.activeMethod, null);
  });

  it("checks the key as it is typed, with no press of Done, and saves nothing", async () => {
    const pill = await startedWithoutKey();
    pill.world.keyCheck = REFUSED_CHECK;
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.REFUSED]);
    assert.equal(pill.controller.view()?.isKeyAccepted, false);
    pill.world.keyCheck = { isUsable: true };
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed-right"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.controller.view()?.isKeyAccepted, true);
    assert.equal(
      pill.calls.some(call => call.startsWith("setApiKey")),
      false
    );
  });

  it("clears the answer when the box is emptied", async () => {
    const pill = await startedWithoutKey();
    pill.world.keyCheck = REFUSED_CHECK;
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "AIza-typed"
    });
    await settle();
    await pill.controller.apply({
      kind: PillActionKind.CHECK_KEY,
      key: "  "
    });
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.controller.view()?.isCheckingKey, false);
  });

  it("says it could not reach Gemini when the check cannot, and clears the note on a new try", async () => {
    const pill = await startedWithoutKey();
    pill.world.keyCheck = {
      isUsable: false,
      failure: KeyFailure.UNREACHABLE,
      detail: "Could not reach the Live API"
    };
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-offline"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, KEY_FAILURE_MESSAGE[KeyFailure.UNREACHABLE]);
    pill.world.keyCheck = { isUsable: true };
    await pill.controller.apply({
      kind: PillActionKind.SUBMIT_KEY,
      key: "AIza-online"
    });
    await settle();
    assert.equal(pill.controller.view()?.keyError, null);
    assert.equal(pill.calls.includes("setApiKey AIza-online"), true);
  });

  it("passes over a key that lands after the prompt was left, and opens with nothing being checked", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    for (const kind of [PillActionKind.CHECK_KEY, PillActionKind.SUBMIT_KEY] as const) {
      await pill.controller.apply({
        kind,
        key: "AIza-late"
      });
    }

    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    await settle();
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.controller.view()?.isCheckingKey, false);
    assert.ok(!pill.calls.some(call => call.endsWith("AIza-late")));
  });

  it("goes back to the choices when cancelled, leaving the engine as it is", async () => {
    const pill = await startedWithoutKey();
    await pill.controller.apply({ kind: PillActionKind.CANCEL_KEY });
    await settle();
    const view = pill.controller.view();
    assert.equal(view?.isKeyPromptShown, false);
    assert.equal(view?.isConnectionOpen, true);
    assert.equal(view?.engine, EngineKind.API_KEY);
  });

  it("keeps the current key and engine when cancelled with a key saved", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    assert.equal(pill.controller.view()?.isKeyPromptShown, true);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
    assert.equal(pill.controller.view()?.isFocusable, true);
    await pill.controller.apply({ kind: PillActionKind.CANCEL_KEY });
    await settle();
    assert.equal(pill.controller.view()?.isKeyPromptShown, false);
    assert.equal(pill.controller.view()?.isFocusable, false);
    assert.equal(pill.controller.view()?.engine, EngineKind.API_KEY);
    assert.equal(pill.engines.length, 1);
  });

  it("stays focusable while the prompt waits, whatever the window asks", async () => {
    const pill = await started({ engineKind: EngineKind.API_KEY });
    await pill.controller.apply({ kind: PillActionKind.ASK_FOR_KEY });
    await pill.controller.apply({
      kind: PillActionKind.SET_FOCUSABLE,
      isFocusable: false
    });
    assert.equal(pill.controller.view()?.isFocusable, true);
  });
});
