import type { EngineKind } from "@/contracts/live-engine.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import type { Card, FlowEvent } from "@/pill/flow/flow.ts";
import { CardKind, FlowEventKind, isConnectCard, isWaitingForSignIn, step } from "@/pill/flow/flow.ts";
import { moveSession } from "@/pill/session/session-state.ts";
import { SessionEventKind } from "@/pill/session/state/session.ts";

// A key in the box asks for nothing new: what the pill says about the conversation stays
const ABOUT_KEY_IN_BOX = new Set<FlowEvent["kind"]>([
  FlowEventKind.KEY_CHANGED,
  FlowEventKind.KEY_ANSWERED,
  FlowEventKind.TAKE_KEY
]);

// What belongs to a card goes with it, whichever event took it away
function leaveCard({ context, card }: { context: PillContext; card: Card }) {
  const { state, deps } = context;
  if (card.kind === CardKind.VOICES) {
    runInBackground({
      context,
      task: deps.voices.close(),
      name: "leaving the voices"
    });
    return;
  }

  if (card.kind === CardKind.KEY) {
    state.isFocusable = false;
  }

  const isSetupLeft = isConnectCard(card) && !isConnectCard(state.card);
  if (isSetupLeft) {
    moveSession({
      context,
      event: {
        kind: SessionEventKind.SETUP_LEFT
      }
    });
  }
}

// Never rejects: a choice that could not be saved is in use all the same, and a conversation waits for it
async function saveEngine({ context: { deps }, engine }: { context: PillContext; engine: EngineKind }) {
  deps.log(`engine -> ${engine}`);
  try {
    await deps.settings.setEngine(engine);
  } catch (error) {
    deps.log(`saving the engine failed: ${errorMessage(error)}`);
  }
}

// Takes the flow on by one event: the only way its state changes. What follows from the new state
// (the conversation, the microphone, the view) is brought up once all of it is in place.
export function dispatch(change: { context: PillContext; event: FlowEvent }) {
  change.context.inOneTurn(() => takeOn(change));
}

function takeOn({ context, event }: { context: PillContext; event: FlowEvent }) {
  const { state, deps } = context;
  const { settings } = deps;
  const last = state.card;
  const next = step({
    flow: {
      card: last,
      engine: settings.engine
    },
    event,
    facts: {
      hasApiKey: settings.hasApiKey,
      isRunning: state.conversation !== undefined
    }
  });
  state.card = next.card;

  const isMoved = next.engine !== settings.engine;
  if (isMoved) {
    state.engineSaved = saveEngine({
      context,
      engine: next.engine
    });
  }

  const isLeft = last.kind !== next.card.kind;
  if (isLeft) {
    leaveCard({
      context,
      card: last
    });
  }

  // Nobody waits for the sign-in any more: its window goes too
  const isWaitOver = isWaitingForSignIn(last) && !isWaitingForSignIn(next.card);
  if (isWaitOver) {
    runInBackground({
      context,
      task: deps.google.cancelSignIn(),
      name: "closing the sign-in window"
    });
  }

  const isKeyAsked = next.card.kind === CardKind.KEY && !ABOUT_KEY_IN_BOX.has(event.kind);
  if (isKeyAsked) {
    moveSession({
      context,
      event: {
        kind: SessionEventKind.KEY_ASKED
      }
    });
  }

  if (next.isRenewed) {
    moveSession({
      context,
      event: {
        kind: SessionEventKind.RENEW
      }
    });
  }

  context.changed();
}
