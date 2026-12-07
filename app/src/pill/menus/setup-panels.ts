import {
  ConnectionMethod,
  type GoogleAccount,
  type GoogleWay,
  PENDING_EXTENSION_FOLDER
} from "@gemini-live/protocol/view";

import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";

// The Google way the person picked is the one the connect card tags "In use" once it connects
function rememberGoogleWay({ context, way }: { context: PillContext; way: GoogleWay }) {
  runInBackground({
    context,
    task: context.deps.settings.setGoogleWay(way),
    name: "remembering the Google way"
  });
}

export function onExtensionNeeded({ context, isNeeded }: { context: PillContext; isNeeded: boolean }) {
  const { state, deps } = context;
  const isGoogleSessionWindingDown = isNeeded && deps.settings.engine !== EngineKind.GOOGLE;
  if (isGoogleSessionWindingDown) {
    return;
  }

  state.isExtensionNeeded = isNeeded;

  if (!isNeeded) {
    // The session arriving while the extension's steps were open is the extension connecting. A way is
    // only remembered once it has connected, never by opening its steps: looking at a row must not change
    // what is in use.
    const isExtensionConnected = state.extensionFolder !== null;
    if (isExtensionConnected) {
      rememberGoogleWay({
        context,
        way: ConnectionMethod.EXTENSION
      });
    }

    state.isConnectionOpenedByUser = false;
    state.extensionFolder = null;
    // A sign-in step that shows who signed in stays until they continue; it is not closed by the session
    // arriving
    state.isSigningIn = state.isSigningIn && state.isSignInDone;
  }

  context.changed();
}

// The sign-in window finished: who signed in is kept and shown on the step, which waits for them to
// continue. An answer of nobody leaves what was shown as it is.
export function onSignedIn({ context, account }: { context: PillContext; account: GoogleAccount | null }) {
  rememberGoogleWay({
    context,
    way: ConnectionMethod.SIGN_IN
  });
  context.state.isSignInDone = true;

  if (account === null) {
    context.changed();
    return;
  }

  runInBackground({
    context,
    task: context.deps.settings.setGoogleAccount(account).then(() => context.changed()),
    name: "remembering who signed in"
  });
}

// "Continue to Gemini": the Google engine takes over and the step closes
export function leaveSignInStep(context: PillContext) {
  context.state.isSigningIn = false;
  context.changed();
}

// Gemini listening means the setup is done: the extension panel, and a key prompt opened beside it,
// give the card back to the transcript
export function closeSetup(context: PillContext) {
  const { state } = context;
  const isSettingUp = state.isExtensionNeeded || state.extensionFolder !== null || state.isSigningIn;
  if (!isSettingUp) {
    return;
  }

  if (state.isKeyPromptShown) {
    hideKeyPanel(context);
  }

  state.isSigningIn = false;
  onExtensionNeeded({
    context,
    isNeeded: false
  });
}

// The steps show once the folder to drag is in place, also when asked for from the settings menu (to
// add the extension to another browser), and hide once an extension connects or they are closed
// The step opens at once, with no folder yet (an empty path), so the card swaps the moment the option is
// pressed; the folder fills in when it is ready, and a failure leaves the choices again
async function showExtensionSteps({ context, isPageOpened }: { context: PillContext; isPageOpened: boolean }) {
  const { state, deps } = context;
  // Asked again from the step itself ("Open the extensions page"): the folder shown stays
  state.extensionFolder ??= PENDING_EXTENSION_FOLDER;
  closeWaysExcept({
    context,
    kept: ConnectionMethod.EXTENSION
  });

  try {
    state.extensionFolder = await deps.google.beginExtensionSetup({ isPageOpened });
  } catch (error) {
    state.extensionFolder = null;
    throw error;
  } finally {
    context.changed();
  }
}

// Closing the steps leaves the plain prompt to add the extension only while it is still missing
export function closeExtensionSteps(context: PillContext) {
  context.state.extensionFolder = null;
  context.changed();
}

// No Chromium browser left (none installed, or the last one uninstalled) means no extension: on the
// subscription engine the setup asks for an API key or a browser, and the extension's steps can't go on.
// A browser installed again re-enables adding the extension.
export function onChromiumChanged({ context, isInstalled }: { context: PillContext; isInstalled: boolean }) {
  const { state, deps } = context;
  state.isChromiumMissing = !isInstalled;

  if (!isInstalled) {
    state.extensionFolder = null;
    state.isExtensionNeeded ||= deps.settings.engine === EngineKind.GOOGLE;
  }

  context.changed();
}

function startExtensionSteps({ context, isPageOpened }: { context: PillContext; isPageOpened: boolean }) {
  if (context.state.isChromiumMissing) {
    return;
  }

  runInBackground({
    context,
    task: showExtensionSteps({
      context,
      isPageOpened
    }),
    name: "extension setup"
  });
}

// "Open the extensions page": the steps, and the browser's page beside them
export function connectExtension(context: PillContext) {
  startExtensionSteps({
    context,
    isPageOpened: true
  });
}

// The sideload row pressed: only its steps open, the person opens the page when they choose to
export function openExtensionSteps(context: PillContext) {
  startExtensionSteps({
    context,
    isPageOpened: false
  });
}

// The one entry to every way of connecting (sign in, extension, API key): the gear menu's
// "Connection…" and the missing-session prompt both land on the same card
export function openConnection(context: PillContext) {
  context.state.isExtensionNeeded = true;
  context.changed();
}

// The gear menu's "Connection…": the same card, which the person can also leave without choosing
export function openConnectionByUser(context: PillContext) {
  context.state.isConnectionOpenedByUser = true;
  openConnection(context);
}

// Back out of a card opened by accident: every way closes and nothing is changed
export function closeConnection(context: PillContext) {
  const { state } = context;
  state.isConnectionOpenedByUser = false;
  state.isExtensionNeeded = false;
  state.extensionFolder = null;
  state.isSigningIn = false;
  const isStatusLeftOver = state.conversation === undefined && state.status === LiveStatus.NEEDS_SETUP;
  if (isStatusLeftOver) {
    state.status = "";
  }

  hideKeyPanel(context);
}

// One way is open at a time, and this is the only place that says so: every way that opens calls it
// with itself, so a new way cannot forget to close the others
function closeWaysExcept({ context, kept }: { context: PillContext; kept: ConnectionMethod }) {
  const { state } = context;
  if (kept !== ConnectionMethod.SIGN_IN) {
    state.isSigningIn = false;
  }

  if (kept !== ConnectionMethod.EXTENSION) {
    state.extensionFolder = null;
  }

  const isKeyBoxToClose = kept !== ConnectionMethod.API_KEY && state.isKeyPromptShown;
  if (isKeyBoxToClose) {
    hideKeyPanel(context);
  }
}

// The sign-in window opens at once and the card moves to its step; a window that fails to open
// leaves the choices again
async function openSignIn(context: PillContext) {
  try {
    await context.deps.google.signIn();
  } catch (error) {
    context.state.isSigningIn = false;
    context.changed();
    throw error;
  }
}

// The sign-in row pressed: only its step opens; the window opens when the person presses the step's button
export function openSignInSteps(context: PillContext) {
  closeWaysExcept({
    context,
    kept: ConnectionMethod.SIGN_IN
  });

  // Opened afresh, nobody has signed in yet; "Switch account" keeps who did until the new answer
  if (!context.state.isSigningIn) {
    context.state.isSignInDone = false;
  }

  context.state.isSigningIn = true;
  context.changed();
}

export function signInGoogle(context: PillContext) {
  openSignInSteps(context);
  runInBackground({
    context,
    task: openSignIn(context),
    name: "Google sign-in"
  });
}

// Back from the sign-in step to the choices; the window itself is closed by the person
export function cancelSignIn(context: PillContext) {
  context.state.isSigningIn = false;
  context.changed();
}

export function askForKey(context: PillContext) {
  const { state } = context;
  // A running session keeps its status: changing the key can still be cancelled
  const isIdle = state.conversation === undefined;
  if (isIdle) {
    state.status = LiveStatus.NEEDS_SETUP;
    state.statusDetail = "";
  }

  closeWaysExcept({
    context,
    kept: ConnectionMethod.API_KEY
  });
  state.isKeyPromptShown = true;
  // Typing needs focus, so the window drops no-activate just for this
  state.isFocusable = true;
  context.changed();
}

export function hideKeyPanel(context: PillContext) {
  const { state } = context;
  state.isKeyPromptShown = false;
  // What the box said goes with it, and a check still running is passed over
  state.keyCheckNumber += 1;
  state.isCheckingKey = false;
  state.isKeyAccepted = false;
  state.keyError = null;
  state.isFocusable = false;
  context.changed();
}

// Selecting transcript text, or typing a key, needs the window to hold focus or the keys go to the
// app underneath. It stops being focusable when it loses activation, unless the key prompt waits.
export function setFocusable({ context, isFocusable }: { context: PillContext; isFocusable: boolean }) {
  const { state, deps } = context;
  state.isFocusable = isFocusable || state.isKeyPromptShown;

  if (!isFocusable) {
    return;
  }

  deps.window.bringToFront();
}
