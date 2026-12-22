import { ConnectionMethod, EngineKind } from "@gemini-live/protocol/view";

import type { Monitor } from "@/contracts/monitor.ts";
import type { PillContext } from "@/pill/context.ts";
import { isSignInDone } from "@/pill/context.ts";
import { expandedWayOf, isConnected } from "@/pill/menus/connect/connect-ways.ts";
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

// The one way Gemini Live is in use by, for the connect card to tag. The way the person has open is the
// one in play, and it is in use only once it is connected: opening another moves the tag away, and
// opening it again brings it back. With none open, it is the way the engine runs on.
function activeMethodOf(context: PillContext) {
  const expanded = expandedWayOf(context.state);
  const { deps } = context;
  const way =
    expanded ?? (deps.settings.engine === EngineKind.API_KEY ? ConnectionMethod.API_KEY : deps.settings.googleWay);
  const isInUse =
    way !== null &&
    isConnected({
      context,
      way
    });
  return isInUse ? way : null;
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
    isExtensionLinked: state.isExtensionLinked,
    canLeaveConnection: state.isConnectionOpenedByUser,
    googleAccount: deps.settings.googleAccount,
    activeMethod: activeMethodOf(context),
    engine: deps.settings.engine,
    microphones: [...state.microphones],
    microphoneId: deps.settings.microphoneId,
    isCameraShared: state.conversation?.isCameraShared ?? false,
    cameraProblem: state.cameraProblem,
    voicePicker: state.voicePicker && {
      ...state.voicePicker
    },
    update: describeUpdate(context),
    glow: state.glow,
    isShown: state.isShown,
    isFocusable: state.isFocusable
  };
}
