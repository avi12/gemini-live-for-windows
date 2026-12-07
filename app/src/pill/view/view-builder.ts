import { ConnectionMethod, EngineKind } from "@gemini-live/protocol/view";

import type { Monitor } from "@/contracts/monitor.ts";
import type { PillContext } from "@/pill/context.ts";
import { isSignInDone } from "@/pill/context.ts";
import { describeUpdate } from "@/pill/menus/update-menu.ts";

// A display as the pill's view carries it
export function displayView(monitor: Monitor) {
  return {
    id: monitor.deviceName,
    index: monitor.index,
    isPrimary: monitor.isPrimary,
    refreshRateHertz: monitor.refreshRateHertz,
    x: monitor.x,
    y: monitor.y,
    width: monitor.width,
    height: monitor.height,
    workRight: monitor.workRight,
    workBottom: monitor.workBottom
  };
}

// The one way Gemini Live is connected by, for the connect card to tag. A key engine with a key is it; else a
// Google one is the Google way last chosen. Nothing is in use while a Google session is still missing
// or a key not yet given.
function activeMethodOf({ state, deps }: PillContext) {
  // A key engine without a key has nothing of its own: a Google way connected meanwhile is what is in
  // use, as soon as it is connected and not only once the person continues to it
  if (deps.settings.engine === EngineKind.API_KEY) {
    if (deps.settings.hasApiKey) {
      return ConnectionMethod.API_KEY;
    }

    // Connected, not merely chosen: someone signed in, or the extension's link is there
    const { googleWay } = deps.settings;
    const isSignedIn =
      googleWay === ConnectionMethod.SIGN_IN && (state.isSignInDone || deps.settings.googleAccount !== null);
    const isLinked = googleWay === ConnectionMethod.EXTENSION && state.isExtensionLinked;
    return isSignedIn || isLinked ? googleWay : null;
  }

  // A card the person opened still says what is in use; one opened by a missing session has nothing yet
  const isSessionMissing = state.isExtensionNeeded && !state.isConnectionOpenedByUser;
  if (isSessionMissing) {
    return null;
  }

  // The extension is in use only while its link is there; with it gone, nothing is
  const { googleWay } = deps.settings;
  const isLinkMissing = googleWay === ConnectionMethod.EXTENSION && !state.isExtensionLinked;
  return isLinkMissing ? null : googleWay;
}

// The whole pill as one snapshot for the Svelte window; nothing in it is stored twice
export function buildView(context: PillContext) {
  const { state, deps, captions } = context;
  const shared = state.conversation?.monitor;
  return {
    status: state.status,
    statusDetail: state.statusDetail,
    isMuted: state.isMuted,
    lines: [...captions.lines],
    links: [...captions.links],
    displays: state.displays.map(displayView),
    pillDisplay: state.pillMonitor?.deviceName ?? null,
    sharedDisplay: shared?.deviceName ?? null,
    isExtensionNeeded: state.isExtensionNeeded,
    isChromiumMissing: state.isChromiumMissing,
    extensionSetup:
      state.extensionFolder === null
        ? null
        : {
            folder: state.extensionFolder,
            isPathFirst: state.isScreenReaderOn
          },
    isKeyPromptShown: state.isKeyPromptShown,
    isCheckingKey: state.isCheckingKey,
    isKeyAccepted: state.isKeyAccepted,
    keyError: state.keyError,
    isSigningIn: state.isSigningIn,
    isSignInDone: isSignInDone(context),
    canLeaveConnection: state.isConnectionOpenedByUser,
    googleAccount: deps.settings.googleAccount,
    activeMethod: activeMethodOf(context),
    engine: deps.settings.engine,
    microphones: [...state.microphones],
    microphoneId: deps.settings.microphoneId,
    isCameraShared: state.conversation?.isCameraShared ?? false,
    cameraProblem: state.cameraProblem,
    update: describeUpdate(context),
    glow: state.glow,
    isShown: state.isShown,
    isFocusable: state.isFocusable
  };
}
