import { ConnectionMethod, type GoogleWay } from "@gemini-live/protocol/view";

import { hasSignedIn, type PillContext, type PillState, runInBackground } from "@/pill/context.ts";

// The Google way the person picked is the one the connect card tags "In use" once it connects
export function rememberGoogleWay({ context, way }: { context: PillContext; way: GoogleWay }) {
  runInBackground({
    context,
    task: context.deps.settings.setGoogleWay(way),
    name: "remembering the Google way"
  });
}

// Clears what the key box says; a check still running is passed over
export function forgetKeyCheck(state: PillState) {
  state.keyCheckNumber += 1;
  state.isCheckingKey = false;
  state.isKeyAccepted = false;
  state.keyError = null;
}

export function hideKeyPanel(context: PillContext) {
  const { state } = context;
  state.isKeyPromptShown = false;
  // What the box said goes with it
  forgetKeyCheck(state);
  state.isFocusable = false;
  context.changed();
}

// The three ways of connecting, each said once: whether its steps are open on the connect card, how
// they close, and whether it is set up and working (not merely chosen)
const WAYS = {
  [ConnectionMethod.SIGN_IN]: {
    isOpen: (state: PillState) => state.isSigningIn,
    close(context: PillContext) {
      context.state.isSigningIn = false;
    },
    isConnected: hasSignedIn
  },
  [ConnectionMethod.EXTENSION]: {
    isOpen: (state: PillState) => state.extensionFolder !== null,
    close(context: PillContext) {
      context.state.extensionFolder = null;
    },
    // Its link is detected and the session it brought is valid (one still missing is what asks for the
    // extension)
    isConnected: ({ state }: PillContext) => state.isExtensionLinked && !state.isExtensionNeeded
  },
  [ConnectionMethod.API_KEY]: {
    isOpen: (state: PillState) => state.isKeyPromptShown,
    close: hideKeyPanel,
    // Only a key Gemini Live accepted is saved
    isConnected: ({ deps }: PillContext) => deps.settings.hasApiKey
  }
} as const satisfies Record<ConnectionMethod, unknown>;

// The way whose steps are open on the connect card: one at a time
export function expandedWayOf(state: PillState) {
  return Object.values(ConnectionMethod).find(way => WAYS[way].isOpen(state)) ?? null;
}

export function isConnected({ context, way }: { context: PillContext; way: ConnectionMethod }) {
  return WAYS[way].isConnected(context);
}

function closeIfOpen({ context, way }: { context: PillContext; way: ConnectionMethod }) {
  if (WAYS[way].isOpen(context.state)) {
    WAYS[way].close(context);
  }
}

// One way is open at a time, and this is the only place that says so: every way that opens calls it
// with itself, so a new way cannot forget to close the others
export function closeWaysExcept({ context, kept }: { context: PillContext; kept: ConnectionMethod }) {
  for (const way of Object.values(ConnectionMethod)) {
    if (way !== kept) {
      closeIfOpen({
        context,
        way
      });
    }
  }
}

// A way's steps close and the card shows the choices again; nothing else changes
export function closeSteps({ context, way }: { context: PillContext; way: ConnectionMethod }) {
  WAYS[way].close(context);
  context.changed();
}
