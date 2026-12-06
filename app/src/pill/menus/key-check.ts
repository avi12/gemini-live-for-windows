import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { KEY_CHECK_BROKE_MESSAGE, KEY_FAILURE_MESSAGE } from "@/pill/menus/key-messages.ts";
import { hideKeyPanel } from "@/pill/menus/setup-panels.ts";
import { restartConversation } from "@/pill/session/conversation.ts";

// Asks Gemini Live whether it takes the key: null when it does, else what to tell the person. Never
// rejects: a check that breaks is a message too.
async function problemWithKey({ context, key }: { context: PillContext; key: string }) {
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

// Runs one check and shows its answer in the box. Only the newest check counts: while one runs, the key
// may be changed again, and the answer for the old key must not be shown against the new one.
// Resolves to whether the key was accepted, or undefined when this check was passed over (or the prompt
// closed meanwhile).
async function verifyKey({ context, key }: { context: PillContext; key: string }) {
  const { state } = context;
  state.keyCheckNumber += 1;
  const mine = state.keyCheckNumber;
  state.isCheckingKey = true;
  state.isKeyAccepted = false;
  state.keyError = null;
  context.changed();

  const problem = await problemWithKey({
    context,
    key
  });
  const isPassedOver = state.keyCheckNumber !== mine || !state.isKeyPromptShown;
  if (isPassedOver) {
    return undefined;
  }

  state.isCheckingKey = false;
  state.isKeyAccepted = problem === null;
  state.keyError = problem;
  context.changed();
  return problem === null;
}

// As the key is typed or pasted: told to the box without a press of Done. An emptied box has nothing to
// say, and any check still running for what was there is passed over.
export async function checkKeyAsTyped({ context, key }: { context: PillContext; key: string }) {
  const { state } = context;
  const isEmpty = key.trim().length === 0;
  if (isEmpty) {
    state.keyCheckNumber += 1;
    state.isCheckingKey = false;
    state.isKeyAccepted = false;
    state.keyError = null;
    context.changed();
    return;
  }

  await verifyKey({
    context,
    key: key.trim()
  });
}

// A key is saved only once Gemini Live has taken it, checked again here so that Done never trusts an
// earlier answer; until then the box stays as it is, with why
export async function submitKey({ context, key }: { context: PillContext; key: string }) {
  const isAccepted = await verifyKey({
    context,
    key
  });
  if (!isAccepted) {
    return;
  }

  await context.deps.settings.setApiKey(key);
  hideKeyPanel(context);
  runInBackground({
    context,
    task: restartConversation(context),
    name: "restarting on the new key"
  });
}
