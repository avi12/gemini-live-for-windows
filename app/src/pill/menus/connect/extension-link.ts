import { ConnectionMethod } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { rememberGoogleWay } from "@/pill/menus/connect/setup-panels.ts";
import { continueWithGoogle } from "@/pill/menus/connect/use-google-engine.ts";

// "Continue to Gemini Live" on the extension's steps, once its link is there: the extension is the way in
// use, the steps close and Gemini starts on the Google engine
export function continueWithExtension(context: PillContext) {
  rememberGoogleWay({
    context,
    way: ConnectionMethod.EXTENSION
  });
  context.state.isConnectionOpenedByUser = false;
  continueWithGoogle({
    context,
    way: ConnectionMethod.EXTENSION
  });
}

// An extension connected (also a second browser's, with the first still there), or the last one went.
// With the steps open a connection is what they wait for, so they close at once and Gemini starts; with
// them closed nothing moves, and the steps offer to continue when they are opened.
export function onExtensionLinkChanged({ context, isLinked }: { context: PillContext; isLinked: boolean }) {
  const { state } = context;
  const isConnectingNow = isLinked && state.extensionFolder !== null;
  state.isExtensionLinked = isLinked;

  if (isConnectingNow) {
    continueWithExtension(context);
    return;
  }

  context.changed();
}
