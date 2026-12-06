import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { KEY_CHECK_BROKE_MESSAGE, KEY_FAILURE_MESSAGE } from "@/pill/menus/key-messages.ts";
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

// Asks Gemini Live whether it takes the key. Never rejects: a check that breaks is a message too.
async function checkKey({ context, key }: { context: PillContext; key: string }) {
  try {
    const check = await context.deps.settings.checkApiKey(key);
    if (check.isUsable) {
      return null;
    }

    context.deps.log(`api key refused (${check.failure}): ${check.detail}`);
    return KEY_FAILURE_MESSAGE[check.failure];
  } catch (error) {
    context.deps.log(`api key check broke: ${errorMessage(error)}`);
    return KEY_CHECK_BROKE_MESSAGE;
  }
}

// A key is saved only once Gemini Live has taken it; until then the box stays as it is, with why
async function submitKey({ context, key }: { context: PillContext; key: string }) {
  const { state, deps } = context;
  const isAlreadyChecking = state.isCheckingKey;
  if (isAlreadyChecking) {
    return;
  }

  state.isCheckingKey = true;
  state.keyError = null;
  context.changed();
  const problem = await checkKey({
    context,
    key
  });
  state.isCheckingKey = false;
  const isKeyPromptGone = !state.isKeyPromptShown;
  if (isKeyPromptGone) {
    // Backed out while it was being checked: nothing is saved
    context.changed();
    return;
  }

  if (problem !== null) {
    state.keyError = problem;
    context.changed();
    return;
  }

  await deps.settings.setApiKey(key);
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
