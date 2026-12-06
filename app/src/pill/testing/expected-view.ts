import { BREATHING_GLOW, ConnectionMethod, EMPTY_PILL_VIEW, EngineKind } from "@gemini-live/protocol/view";
import type { PillView } from "@gemini-live/protocol/view";

import { LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { DESK, HEADSET } from "@/pill/testing/fake-deps.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";
import { displayView } from "@/pill/view/view-builder.ts";

// The view the fake pill shows at rest and once listening, which the tests compare against

const CHECK_UPDATE: NonNullable<PillView["update"]> = {
  readyVersion: null,
  isAutoUpdateOn: true
};

// What a fake pill tags "In use": on the Google engine, the way tried first; on the key engine, the key
// once it is given (while its prompt waits, nothing is)
function activeMethodOf({ engine, isKeyPromptShown }: Pick<PillView, "engine" | "isKeyPromptShown">) {
  if (engine === EngineKind.API_KEY) {
    return isKeyPromptShown ? null : ConnectionMethod.API_KEY;
  }

  return ConnectionMethod.SIGN_IN;
}

export function expectedView(overrides: Partial<PillView> = {}) {
  const base: PillView = {
    ...EMPTY_PILL_VIEW,
    displays: [displayView(PRIMARY), displayView(SECONDARY)],
    pillDisplay: PRIMARY.deviceName,
    update: CHECK_UPDATE,
    ...overrides
  };
  const view: PillView = {
    ...base,
    activeMethod: overrides.activeMethod === undefined ? activeMethodOf(base) : overrides.activeMethod
  };
  return view;
}

export const LISTENING: Partial<PillView> = {
  status: LiveStatus.LISTENING,
  isShown: true,
  sharedDisplay: PRIMARY.deviceName,
  microphones: [HEADSET, DESK],
  glow: BREATHING_GLOW
};

export async function started(options: Parameters<typeof createFakePill>[0] = {}) {
  const pill = createFakePill(options);
  await pill.controller.onTrigger(KeyTrigger.TAP);
  await settle();
  return pill;
}
