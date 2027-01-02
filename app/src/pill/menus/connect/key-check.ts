import { KeyNotSealedError } from "@/core/settings/key-not-sealed-error.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { CardKind, FlowEventKind } from "@/pill/flow/flow.ts";
import { KeyCheckKind } from "@/pill/flow/key-card.ts";
import type { KeyChecking } from "@/pill/flow/key-card.ts";
import {
  KEY_CHECK_BROKE_MESSAGE,
  KEY_FAILURE_MESSAGE,
  KEY_NOT_SEALED_MESSAGE
} from "@/pill/menus/connect/key-messages.ts";

interface KeyInBox {
  context: PillContext;
  key: string;
  check: KeyChecking;
}

// Whether the box still waits for this check: it is there, and no other key was put in it since
function isAwaited({ context, check }: Pick<KeyInBox, "context" | "check">) {
  const { card } = context.state;
  return card.kind === CardKind.KEY && card.check === check;
}

// Asks Gemini Live whether it takes the key: null when it does, else what to tell the person. Never
// rejects: a check that breaks is a message too.
async function problemWithKey({ context, key }: Pick<KeyInBox, "context" | "key">) {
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

// Keeps a key Gemini Live takes: null once it is in use, as it is also when it could not be written
async function problemWithKeeping({ context, key }: Pick<KeyInBox, "context" | "key">) {
  try {
    await context.deps.settings.setApiKey(key);
    return null;
  } catch (error) {
    context.deps.log(`saving the api key failed: ${errorMessage(error)}`);
    return error instanceof KeyNotSealedError ? KEY_NOT_SEALED_MESSAGE : null;
  }
}

// A key Gemini Live takes is then kept, unless the box has moved on meanwhile
async function problemWithSubmitted({ context, key, check }: KeyInBox) {
  const problem = await problemWithKey({
    context,
    key
  });
  const isToKeep =
    problem === null &&
    isAwaited({
      context,
      check
    });
  return isToKeep
    ? problemWithKeeping({
        context,
        key
      })
    : problem;
}

// Runs one check and shows its answer in the box. The flow passes an answer over once the box holds
// another key or is gone, so the card says how it went: nothing is checked here after the wait.
async function verifyKey({
  context,
  key,
  problemOf
}: Pick<KeyInBox, "context" | "key"> & { problemOf: (asked: KeyInBox) => Promise<string | null> }) {
  const check: KeyChecking = { kind: KeyCheckKind.CHECKING };
  dispatch({
    context,
    event: {
      kind: FlowEventKind.KEY_CHANGED,
      check
    }
  });

  // With no box to answer in, Gemini Live is not asked
  const isAsked = isAwaited({
    context,
    check
  });
  if (!isAsked) {
    return check;
  }

  const problem = await problemOf({
    context,
    key,
    check
  });
  dispatch({
    context,
    event: {
      kind: FlowEventKind.KEY_ANSWERED,
      check,
      problem
    }
  });
  return check;
}

// As the key is typed or pasted: told to the box without a press of Done. An emptied box has nothing to
// say, and any check still running for what was there is passed over.
export async function checkKeyAsTyped({ context, key }: { context: PillContext; key: string }) {
  const typed = key.trim();
  const isEmpty = typed.length === 0;
  if (isEmpty) {
    dispatch({
      context,
      event: {
        kind: FlowEventKind.KEY_CHANGED,
        check: null
      }
    });
    return;
  }

  await verifyKey({
    context,
    key: typed,
    problemOf: problemWithKey
  });
}

// A key is saved only once Gemini Live has taken it, checked again here so that Done never trusts an
// earlier answer; until then the box stays as it is, with why. Live goes on with it only if the box still
// waits for it once it is saved: the flow passes over a key that was refused or is no longer in the box.
export async function submitKey({ context, key }: { context: PillContext; key: string }) {
  const check = await verifyKey({
    context,
    key,
    problemOf: problemWithSubmitted
  });
  dispatch({
    context,
    event: {
      kind: FlowEventKind.TAKE_KEY,
      check
    }
  });
}
