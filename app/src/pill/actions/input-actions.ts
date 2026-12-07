import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { checkKeyAsTyped, submitKey } from "@/pill/menus/key-check.ts";
import { refreshMicrophones, setMicrophone } from "@/pill/menus/microphones.ts";
import {
  askForKey,
  cancelSignIn,
  closeConnection,
  closeExtensionSteps,
  connectExtension,
  hideKeyPanel,
  leaveSignInStep,
  openConnection,
  openConnectionByUser,
  openExtensionSteps,
  openSignInSteps,
  signInGoogle
} from "@/pill/menus/setup-panels.ts";
import { switchEngine } from "@/pill/session/conversation.ts";

// Backs out of the prompt to the choices, where another way to connect can be picked; the engine
// stays as it is until one is
function cancelKey(context: PillContext) {
  hideKeyPanel(context);
  openConnection(context);
}

// Both Google ways (sign in, extension) are the Google engine's: pressing one while on the key engine
// moves to it, so the session that arrives is the one used and the card closes
function useGoogleEngine(context: PillContext) {
  runInBackground({
    context,
    task: switchEngine({
      context,
      kind: EngineKind.GOOGLE
    }),
    name: "switching to the Google engine"
  });
}

// What the person feeds in: the microphone, the API key, the extension, a link or text to copy
export async function applyInputAction({ context, action }: { context: PillContext; action: PillAction }) {
  switch (action.kind) {
    case PillActionKind.SET_MICROPHONE:
      await setMicrophone({
        context,
        id: action.microphoneId
      });
      return true;
    case PillActionKind.REFRESH_MICROPHONES:
      runInBackground({
        context,
        task: refreshMicrophones(context),
        name: "listing microphones"
      });
      return true;
    case PillActionKind.ASK_FOR_KEY:
      askForKey(context);
      return true;
    case PillActionKind.SUBMIT_KEY:
      await submitKey({
        context,
        key: action.key
      });
      return true;
    case PillActionKind.CHECK_KEY:
      await checkKeyAsTyped({
        context,
        key: action.key
      });
      return true;
    case PillActionKind.CANCEL_KEY:
      cancelKey(context);
      return true;
    case PillActionKind.CONNECT_EXTENSION:
      connectExtension(context);
      useGoogleEngine(context);
      return true;
    case PillActionKind.OPEN_EXTENSION_STEPS:
      openExtensionSteps(context);
      return true;
    case PillActionKind.CLOSE_EXTENSION_STEPS:
      closeExtensionSteps(context);
      return true;
    case PillActionKind.OPEN_SIGN_IN_STEPS:
      openSignInSteps(context);
      return true;
    case PillActionKind.SIGN_IN_GOOGLE:
      signInGoogle(context);
      return true;
    case PillActionKind.CONTINUE_WITH_GOOGLE:
      leaveSignInStep(context);
      useGoogleEngine(context);
      return true;
    case PillActionKind.CANCEL_SIGN_IN:
      cancelSignIn(context);
      return true;
    case PillActionKind.OPEN_CONNECTION:
      openConnectionByUser(context);
      return true;
    case PillActionKind.CLOSE_CONNECTION:
      closeConnection(context);
      return true;
    case PillActionKind.OPEN_LINK:
      context.deps.log(`open link: ${action.uri}`);
      context.deps.openExternal(new URL(action.uri).href);
      return true;
    case PillActionKind.COPY_TEXT:
      await context.deps.copyText(action.text);
      return true;
    default:
      return false;
  }
}
