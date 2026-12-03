import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";

export function onExtensionNeeded({ context, isNeeded }: { context: PillContext; isNeeded: boolean }) {
  const { state, deps } = context;
  const isGoogleSessionWindingDown = isNeeded && deps.settings.engine !== EngineKind.GOOGLE;
  if (isGoogleSessionWindingDown) {
    return;
  }

  state.isExtensionNeeded = isNeeded;

  if (!isNeeded) {
    state.extensionFolder = null;
  }

  context.changed();
}

// Gemini listening means the setup is done: the extension panel, and a key prompt opened beside it,
// give the card back to the transcript
export function closeSetup(context: PillContext) {
  const { state } = context;
  const isSettingUp = state.isExtensionNeeded || state.extensionFolder !== null;
  if (!isSettingUp) {
    return;
  }

  if (state.isKeyPromptShown) {
    hideKeyPanel(context);
  }

  onExtensionNeeded({
    context,
    isNeeded: false
  });
}

// The steps show once the folder to drag is in place, also when asked for from the settings menu (to
// add the extension to another browser), and hide once an extension connects or they are closed
async function showExtensionSteps(context: PillContext) {
  context.state.extensionFolder = await context.deps.google.beginExtensionSetup();
  context.changed();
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

export function connectExtension(context: PillContext) {
  if (context.state.isChromiumMissing) {
    return;
  }

  runInBackground({
    context,
    task: showExtensionSteps(context),
    name: "extension setup"
  });
}

export function askForKey(context: PillContext) {
  const { state } = context;
  // A running session keeps its status: changing the key can still be cancelled
  const isIdle = state.conversation === undefined;
  if (isIdle) {
    state.status = LiveStatus.NEEDS_API_KEY;
    state.statusDetail = "";
  }

  state.isKeyPromptShown = true;
  // Typing needs focus, so the window drops no-activate just for this
  state.isFocusable = true;
  context.changed();
}

export function hideKeyPanel(context: PillContext) {
  context.state.isKeyPromptShown = false;
  context.state.isFocusable = false;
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
