import { type GoogleAccount } from "@gemini-live/protocol/view";

import { UNNAMED_ACCOUNT } from "@/contracts/google-account.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { CardKind, FlowEventKind } from "@/pill/flow/flow.ts";
import { showAccountVoices } from "@/pill/menus/voices.ts";

// The sign-in window finished: who signed in is kept. The voice card that asked for them goes on with the
// account's voices; the sign-in step shows who it is and waits for them to continue.
export function onSignedIn({ context, account }: { context: PillContext; account: GoogleAccount | null }) {
  const { state, deps } = context;
  // In use from now on, so no press comes between: only the saving takes a while
  runInBackground({
    context,
    task: deps.settings.setGoogleAccount(account ?? UNNAMED_ACCOUNT),
    name: "saving who signed in"
  });

  const isForVoices = state.card.kind === CardKind.VOICES && state.card.isAdding;
  if (isForVoices) {
    showAccountVoices(context);
    return;
  }

  dispatch({
    context,
    event: {
      kind: FlowEventKind.SIGNED_IN
    }
  });
}

// The sign-in window was closed with nobody signed in: the voice card goes back to offering it
export function onSignInClosed(context: PillContext) {
  dispatch({
    context,
    event: {
      kind: FlowEventKind.SIGN_IN_CLOSED
    }
  });
}

// "Disconnect" on the sign-in step: the app forgets who signed in and their session, and the step offers
// signing in again. Live goes on with no account if it was on this one, and as it is otherwise.
export async function disconnectGoogle(context: PillContext) {
  const { deps } = context;
  dispatch({
    context,
    event: {
      kind: FlowEventKind.DISCONNECTED
    }
  });
  // At once, as emptying the browser can take seconds: the account is offered no more meanwhile
  const forgotten = Promise.all([deps.settings.setGoogleAccount(null), deps.google.signOut()]);
  context.changed();
  await forgotten;
}
