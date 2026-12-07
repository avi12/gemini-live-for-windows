import { EngineKind, type GoogleWay } from "@gemini-live/protocol/view";

import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { closeSteps } from "@/pill/menus/connect/connect-ways.ts";
import { switchEngine } from "@/pill/session/conversation.ts";

// Both Google ways (sign in, extension) are the Google engine's: continuing with one while on the key
// engine moves to it, so the session that arrives is the one used and the card closes
export function useGoogleEngine(context: PillContext) {
  runInBackground({
    context,
    task: switchEngine({
      context,
      kind: EngineKind.GOOGLE
    }),
    name: "switching to the Google engine"
  });
}

// "Continue to Gemini Live" on a Google way's step: the step closes and the Google engine takes over
export function continueWithGoogle({ context, way }: { context: PillContext; way: GoogleWay }) {
  closeSteps({
    context,
    way
  });
  useGoogleEngine(context);
}
