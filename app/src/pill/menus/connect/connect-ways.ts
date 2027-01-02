import { ConnectionMethod, EngineKind } from "@gemini-live/protocol/view";

import { hasSignedIn, type PillContext } from "@/pill/context.ts";
import type { Card } from "@/pill/flow/flow.ts";
import { CardKind } from "@/pill/flow/flow.ts";

// The way each engine connects by: no account, the key, or signing in with Google
const WAY_OF_ENGINE = {
  [EngineKind.ANONYMOUS]: ConnectionMethod.NONE,
  [EngineKind.API_KEY]: ConnectionMethod.API_KEY,
  [EngineKind.GOOGLE]: ConnectionMethod.SIGN_IN
} as const satisfies Record<EngineKind, ConnectionMethod>;

// Whether a way is set up and working, not merely chosen
const IS_CONNECTED = {
  // Nothing to set up
  [ConnectionMethod.NONE]: () => true,
  [ConnectionMethod.SIGN_IN]: hasSignedIn,
  // Only a key Gemini Live accepted is saved
  [ConnectionMethod.API_KEY]: ({ deps }: PillContext) => deps.settings.hasApiKey
} as const satisfies Record<ConnectionMethod, (context: PillContext) => boolean>;

// The way whose steps are open on the connect card
function expandedWayOf(card: Card) {
  switch (card.kind) {
    case CardKind.SIGN_IN:
      return ConnectionMethod.SIGN_IN;
    case CardKind.KEY:
      return ConnectionMethod.API_KEY;
    default:
      return null;
  }
}

// The one way Gemini Live is in use by, for the connect card to tag. The way the person has open is the
// one in play, and it is in use only once it is connected: opening another moves the tag away, and
// opening it again brings it back. With none open, it is the way the engine runs on.
export function activeMethodOf(context: PillContext) {
  const way = expandedWayOf(context.state.card) ?? WAY_OF_ENGINE[context.deps.settings.engine];
  return IS_CONNECTED[way](context) ? way : null;
}
