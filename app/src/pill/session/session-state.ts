import { REST_GLOW } from "@gemini-live/protocol/view";

import { LiveStatus } from "@/contracts/live-engine.ts";
import type { PillContext } from "@/pill/context.ts";
import { closeSetup } from "@/pill/menus/connect/setup-panels.ts";

export function setStatus({ context, status, detail = "" }: { context: PillContext; status: string; detail?: string }) {
  context.state.status = status;
  context.state.statusDetail = detail;

  if (status === LiveStatus.LISTENING) {
    closeSetup(context);
  }

  context.changed();
}

export function setMuted({ context, isMuted }: { context: PillContext; isMuted: boolean }) {
  const { state } = context;
  state.isMuted = isMuted;

  const { conversation } = state;
  const isRunning = conversation !== undefined;
  if (isRunning) {
    conversation.isMuted = isMuted;
  }

  context.changed();
}

// Lets go of the session: no more events, no share border, glow at rest
export function detach(context: PillContext) {
  const { state, deps } = context;
  state.conversation = undefined;
  deps.shareBorder.hideBorder();
  state.glow = REST_GLOW;
  context.changed();
}
