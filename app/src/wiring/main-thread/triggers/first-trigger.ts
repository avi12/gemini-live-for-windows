import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { ActivationKind } from "@/entry/activation/activation.ts";
import type { Activation } from "@/entry/activation/activation.ts";

/**
 * The press a start was made for, whether this copy becomes the app or hands it over. Null for a start
 * nobody asked for, at sign-in or after a crash, which only readies the app.
 */
export function pressOf(activation: Activation) {
  const isReadyOnly = activation.kind === ActivationKind.STARTUP || activation.kind === ActivationKind.RECOVERED;
  if (isReadyOnly) {
    return null;
  }

  return activation.kind === ActivationKind.KEY ? activation.trigger : KeyTrigger.TAP;
}

// The very first run shows the pill however it started, so the setup is in view unasked.
export function firstTriggerOf({ activation, isFirstRun }: { activation: Activation; isFirstRun: boolean }) {
  const unasked = isFirstRun ? KeyTrigger.TAP : undefined;
  return pressOf(activation) ?? unasked;
}
