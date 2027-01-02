import { CameraProblem, PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import type { PillContext } from "@/pill/context.ts";
import { isCurrent, runInBackground } from "@/pill/context.ts";
import { shareDisplay } from "@/pill/menus/displays.ts";
import { askAnew } from "@/pill/menus/newest-ask.ts";
import { endConversation } from "@/pill/session/conversation.ts";
import { setMuted } from "@/pill/session/session-state.ts";
import { isMicShut } from "@/pill/session/state/mic.ts";

const NEEDS_GOOGLE_ENGINE = "Camera sharing needs the Gemini subscription engine";
const NO_SESSION_FOR_CAMERA = "Camera sharing needs a running session";

// Camera share rides the Google engine's frame pull; the API-key engine pushes the screen itself
async function setCamera({ context, isOn }: { context: PillContext; isOn: boolean }) {
  const { deps, state } = context;
  const isGoogle = deps.settings.engine === EngineKind.GOOGLE;
  if (!isGoogle) {
    deps.log(NEEDS_GOOGLE_ENGINE);
    return;
  }

  const { conversation } = state;
  const isIdle = conversation === undefined;
  if (isIdle) {
    deps.log(NO_SESSION_FOR_CAMERA);
    return;
  }

  // A camera that would not open leaves the screen shared, and says why in the card
  const ask = askAnew(conversation);
  const isSwitched = await conversation.useCamera(isOn);
  const problem = isSwitched ? null : await problemOfCamera(context);
  // Switched again since, or another conversation took its place, whose camera was never asked for
  const isPassedOver =
    ask.aborted ||
    !isCurrent({
      context,
      engine: conversation
    });
  if (isPassedOver) {
    return;
  }

  state.cameraProblem = problem;
  context.changed();
}

// Access off comes first (nothing else matters then); with access on, another app using the camera is
// the likely cause, named when Windows' record says which
async function problemOfCamera({ deps }: PillContext) {
  if (deps.cameraAccess.isDenied()) {
    return {
      kind: CameraProblem.ACCESS_DENIED,
      appName: null
    };
  }

  const [user] = await deps.cameraAccess.usersNow();
  return {
    kind: user === undefined ? CameraProblem.UNAVAILABLE : CameraProblem.IN_USE,
    appName: user ?? null
  };
}

function closeCameraProblem(context: PillContext) {
  context.state.cameraProblem = null;
  context.changed();
}

// What the running conversation does: mute, end, the shared display and the camera
export async function applyConversationAction({ context, action }: { context: PillContext; action: PillAction }) {
  switch (action.kind) {
    case PillActionKind.MUTE:
      // The tracked state, not the engine's, so it works across a reconnect
      setMuted({
        context,
        isMuted: !isMicShut(context.state.mic)
      });
      return true;
    case PillActionKind.END:
      runInBackground({
        context,
        task: endConversation(context),
        name: "ending"
      });
      return true;
    case PillActionKind.SHARE:
      shareDisplay({
        context,
        displayId: action.displayId
      });
      return true;
    case PillActionKind.SET_CAMERA:
      runInBackground({
        context,
        task: setCamera({
          context,
          isOn: action.isOn
        }),
        name: "switching the camera"
      });
      return true;
    case PillActionKind.OPEN_CAMERA_SETTINGS:
      context.deps.cameraAccess.openSettings();
      return true;
    case PillActionKind.CLOSE_CAMERA_PROBLEM:
      closeCameraProblem(context);
      return true;
    default:
      return false;
  }
}
