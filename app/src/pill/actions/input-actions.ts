import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { refreshMicrophones, setMicrophone } from "@/pill/menus/microphones.ts";
import {
  askForKey,
  cancelSignIn,
  closeExtensionSteps,
  connectExtension,
  hideKeyPanel,
  openConnection,
  openExtensionSteps,
  signInGoogle
} from "@/pill/menus/setup-panels.ts";
import { restartConversation } from "@/pill/session/conversation.ts";

async function submitKey({ context, key }: { context: PillContext; key: string }) {
  await context.deps.settings.setApiKey(key);
  hideKeyPanel(context);
  runInBackground({
    context,
    task: restartConversation(context),
    name: "restarting on the new key"
  });
}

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
    case PillActionKind.CANCEL_KEY:
      cancelKey(context);
      return true;
    case PillActionKind.CONNECT_EXTENSION:
      connectExtension(context);
      return true;
    case PillActionKind.OPEN_EXTENSION_STEPS:
      openExtensionSteps(context);
      return true;
    case PillActionKind.CLOSE_EXTENSION_STEPS:
      closeExtensionSteps(context);
      return true;
    case PillActionKind.SIGN_IN_GOOGLE:
      signInGoogle(context);
      return true;
    case PillActionKind.CANCEL_SIGN_IN:
      cancelSignIn(context);
      return true;
    case PillActionKind.OPEN_CONNECTION:
      openConnection(context);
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
