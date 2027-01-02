import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { FlowEventKind } from "@/pill/flow/flow.ts";
import { checkSavedSignIn, forgetEndedSignIn } from "@/pill/menus/connect/saved-sign-in.ts";

// What the card that asked for the sign-in window says when it would not open
export const SIGN_IN_WINDOW_PROBLEM = "The sign-in window couldn't open. Try again, or restart Gemini Live.";

// Opens the sign-in window for whichever card waits for it. The log gets the reason, the person plain words
export async function openSignInWindow(context: PillContext) {
  const { deps } = context;
  try {
    await deps.google.signIn();
  } catch (error) {
    deps.log(`the sign-in window did not open: ${errorMessage(error)}`);
    dispatch({
      context,
      event: {
        kind: FlowEventKind.SIGN_IN_FAILED
      }
    });
    throw new Error(SIGN_IN_WINDOW_PROBLEM, { cause: error });
  }
}

// The steps of signing in, or who is signed in. Google may have ended that sign-in since it was last used,
// so it is asked before the person goes on with it
export function openSignInSteps(context: PillContext) {
  dispatch({
    context,
    event: {
      kind: FlowEventKind.OPEN_SIGN_IN
    }
  });
  runInBackground({
    context,
    task: checkSavedSignIn(context),
    name: "checking the saved sign-in"
  });
}

// The sign-in window opens at once, and the card shows its step
export function signInGoogle(context: PillContext) {
  dispatch({
    context,
    event: {
      kind: FlowEventKind.OPEN_SIGN_IN
    }
  });
  runInBackground({
    context,
    task: openSignInWindow(context),
    name: "Google sign-in"
  });
}

// Google is chosen but has no sign-in it takes: the card opens on the sign-in step, where the person
// presses for the window, or goes back to the other ways
export function askToSignIn(context: PillContext) {
  forgetEndedSignIn(context);
  dispatch({
    context,
    event: {
      kind: FlowEventKind.SIGN_IN_ENDED
    }
  });
}

// Selecting transcript text needs the window to hold focus or the keys go to the app underneath. It stops
// being focusable when it loses activation, unless the key prompt waits (the view adds that).
export function setFocusable({ context, isFocusable }: { context: PillContext; isFocusable: boolean }) {
  const { state, deps } = context;
  state.isFocusable = isFocusable;

  if (!isFocusable) {
    return;
  }

  deps.window.bringToFront();
}
