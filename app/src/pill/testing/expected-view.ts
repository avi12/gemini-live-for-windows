import { BREATHING_GLOW, EMPTY_PILL_VIEW } from "@gemini-live/protocol/view";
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

export function expectedView(overrides: Partial<PillView> = {}) {
  const view: PillView = {
    ...EMPTY_PILL_VIEW,
    displays: [displayView(PRIMARY), displayView(SECONDARY)],
    pillDisplay: PRIMARY.deviceName,
    update: CHECK_UPDATE,
    ...overrides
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
