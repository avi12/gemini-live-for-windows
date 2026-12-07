import { ConnectionMethod } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { continueWithGoogle } from "@/pill/menus/connect/use-google-engine.ts";

// An extension connected (also a second browser's, with the first still there), or the last one went.
// With the steps open a connection is what they wait for, so they close at once and Gemini starts; with
// them closed nothing moves, and the steps offer to continue when they are opened.
export function onExtensionLinkChanged({ context, isLinked }: { context: PillContext; isLinked: boolean }) {
  const { state } = context;
  const isConnectingNow = isLinked && state.extensionFolder !== null;
  state.isExtensionLinked = isLinked;

  if (isConnectingNow) {
    continueWithGoogle({
      context,
      way: ConnectionMethod.EXTENSION
    });
    return;
  }

  context.changed();
}
