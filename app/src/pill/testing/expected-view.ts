import { BREATHING_GLOW, ConnectionMethod, EMPTY_PILL_VIEW, EngineKind } from "@gemini-live/protocol/view";
import type { PillView } from "@gemini-live/protocol/view";

import { LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { DESK, HEADSET, LOUDSPEAKER } from "@/pill/testing/fake-deps.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";
import { displayView } from "@/pill/view/view-builder.ts";

// The view the fake pill shows at rest and once listening, which the tests compare against

const CHECK_UPDATE: NonNullable<PillView["update"]> = {
  readyVersion: null,
  isAutoUpdateOn: true
};

// What a fake pill tags "In use": on the key engine, the key once it is given (while its prompt is open,
// the key way is the open one and the fake has a key); on the Google engine nothing, as no fake has
// signed in
function activeMethodOf({ engine }: Pick<PillView, "engine">) {
  return engine === EngineKind.API_KEY ? ConnectionMethod.API_KEY : null;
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
  speakers: [LOUDSPEAKER],
  glow: BREATHING_GLOW
};

export async function started(options: Parameters<typeof createFakePill>[0] = {}) {
  const pill = createFakePill(options);
  await pill.controller.onTrigger(KeyTrigger.TAP);
  await settle();
  return pill;
}
