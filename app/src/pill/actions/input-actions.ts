import { ConnectionMethod, PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { closeSteps, hideKeyPanel } from "@/pill/menus/connect/connect-ways.ts";
import { continueWithExtension } from "@/pill/menus/connect/extension-link.ts";
import { checkKeyAsTyped, submitKey } from "@/pill/menus/connect/key-check.ts";
import {
  askForKey,
  closeConnection,
  connectExtension,
  openConnection,
  openConnectionByUser,
  openExtensionSteps,
  openSignInSteps,
  signInGoogle
} from "@/pill/menus/connect/setup-panels.ts";
import { continueWithGoogle, useGoogleEngine } from "@/pill/menus/connect/use-google-engine.ts";
import { refreshMicrophones, setMicrophone } from "@/pill/menus/microphones.ts";

// Backs out of the prompt to the choices, where another way to connect can be picked; the engine
// stays as it is until one is
function cancelKey(context: PillContext) {
  hideKeyPanel(context);
  openConnection(context);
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
      refreshMicrophones(context);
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
    case PillActionKind.CONTINUE_WITH_EXTENSION:
      continueWithExtension(context);
      return true;
    case PillActionKind.OPEN_EXTENSION_STEPS:
      openExtensionSteps(context);
      return true;
    case PillActionKind.CLOSE_EXTENSION_STEPS:
      closeSteps({
        context,
        way: ConnectionMethod.EXTENSION
      });
      return true;
    case PillActionKind.OPEN_SIGN_IN_STEPS:
      openSignInSteps(context);
      return true;
    case PillActionKind.SIGN_IN_GOOGLE:
      signInGoogle(context);
      return true;
    case PillActionKind.CONTINUE_WITH_GOOGLE:
      continueWithGoogle({
        context,
        way: ConnectionMethod.SIGN_IN
      });
      return true;
    // Back from the sign-in step to the choices; the window itself is closed by the person
    case PillActionKind.CANCEL_SIGN_IN:
      closeSteps({
        context,
        way: ConnectionMethod.SIGN_IN
      });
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
