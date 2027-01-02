import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { FlowEventKind } from "@/pill/flow/flow.ts";

/**
 * Google has ended the sign-in saved here, so nothing of it is kept: who it was, their session and their
 * voices. A name left behind would look like being signed in, and would still do so after a restart.
 */
export function forgetEndedSignIn(context: PillContext) {
  const { deps } = context;
  deps.log("google: the saved sign-in has ended, and is forgotten");
  runInBackground({
    context,
    task: Promise.all([deps.settings.setGoogleAccount(null), deps.google.forgetSession()]),
    name: "forgetting the ended sign-in"
  });
  context.changed();
}

/**
 * Whether Google still takes the sign-in saved here; one that it has ended is forgotten, and the sign-in
 * step says so. Rejects when Google can't be asked, which says nothing about the sign-in.
 */
export async function checkSavedSignIn(context: PillContext) {
  const { settings, google } = context.deps;
  const asked = settings.googleAccount;
  if (!asked) {
    return false;
  }

  const isTaken = await google.isSignedIn();
  // Someone may have signed in meanwhile, and the answer is not about them
  const isAboutThem = settings.googleAccount === asked;
  const isOver = !isTaken && isAboutThem;
  if (isOver) {
    context.inOneTurn(() => {
      forgetEndedSignIn(context);
      dispatch({
        context,
        event: {
          kind: FlowEventKind.SIGN_IN_FOUND_ENDED
        }
      });
    });
  }

  return isTaken;
}
