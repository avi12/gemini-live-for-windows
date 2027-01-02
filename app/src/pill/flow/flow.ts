import { EngineKind } from "@/contracts/live-engine.ts";
import { nextCard, withSignInNotice } from "@/pill/flow/card-moves.ts";
import { CardKind, isConnectCard, isWaitingForSignIn, NO_CARD, SignInNotice } from "@/pill/flow/card.ts";
import type { Card, VoicesCard } from "@/pill/flow/card.ts";
import { FlowEventKind } from "@/pill/flow/flow-event.ts";
import type { FlowEvent } from "@/pill/flow/flow-event.ts";
import { KeyCheckKind } from "@/pill/flow/key-card.ts";
import type { KeyChecking } from "@/pill/flow/key-card.ts";
import { isLacking, unfilledList } from "@/pill/flow/voice-list.ts";

// The pill's flow as one state: which card has the transcript's place, and the way Live is connected by.
// `step` says what every event makes of it, and is the only place that does. Everything else (the
// conversation, the microphone, the view) follows the state, so nothing can be left half way.

export { CardKind, FlowEventKind, isConnectCard, isWaitingForSignIn, NO_CARD, SignInNotice };
export type { Card, FlowEvent };

export interface Flow {
  card: Card;
  // The way Live is connected by: what is saved, and what it goes back to after a trial
  engine: EngineKind;
}

// What the events are judged by, besides the state
interface FlowFacts {
  hasApiKey: boolean;
  isRunning: boolean;
}

interface FlowStep extends Flow {
  // The conversation starts again although the engine is the same: a new key or account, or a retry
  isRenewed: boolean;
}

// The card still says that this check took its key. Once it says something else, or is gone, the person
// went on to another key or another way.
function isKeyAccepted({ card, check }: { card: Card; check: KeyChecking }) {
  return card.kind === CardKind.KEY && card.check?.kind === KeyCheckKind.ACCEPTED && card.check.answered === check;
}

// What the conversation runs on. The account's voices are listed and heard over the account, but that
// changes nothing that is saved.
export function engineToRun({ card, engine }: Flow) {
  const isTrial = card.kind === CardKind.VOICES && card.trialOver !== null;
  return isTrial ? EngineKind.GOOGLE : engine;
}

// Live moves to the account only for a voice it is known not to have without it
function keepVoice({ flow, voice }: { flow: Flow; voice: string }) {
  const { card, engine } = flow;
  if (card.kind !== CardKind.VOICES) {
    return flow;
  }

  const isAccountNeeded =
    card.trialOver !== null &&
    isLacking({
      list: card.trialOver,
      voice
    });
  return {
    card: NO_CARD,
    engine: isAccountNeeded ? EngineKind.GOOGLE : engine
  };
}

// The voice card lists the account's voices, unless it is gone. Off the account that is a trial
function listAccountVoices(flow: Flow) {
  const { card, engine } = flow;
  if (card.kind !== CardKind.VOICES) {
    return flow;
  }

  const isOnAccount = engine === EngineKind.GOOGLE;
  const next: VoicesCard = {
    kind: CardKind.VOICES,
    list: unfilledList(),
    isAdding: false,
    trialOver: isOnAccount ? null : (card.trialOver ?? card.list)
  };
  return {
    card: next,
    engine
  };
}

// Without a key the key way is only asked about: Live goes on as it is until there is one
function pickEngine({ flow, picked, facts }: { flow: Flow; picked: EngineKind; facts: FlowFacts }) {
  const isKeyMissing = picked === EngineKind.API_KEY && !facts.hasApiKey;
  if (isKeyMissing) {
    return {
      card: nextCard({
        card: flow.card,
        event: {
          kind: FlowEventKind.OPEN_KEY
        }
      }),
      engine: flow.engine
    };
  }

  return {
    card: NO_CARD,
    engine: picked
  };
}

// The flow after an event
function moveOn({ flow, event, facts }: { flow: Flow; event: FlowEvent; facts: FlowFacts }) {
  const { card, engine } = flow;
  switch (event.kind) {
    case FlowEventKind.END: {
      const isTrial = engineToRun(flow) !== engine;
      return {
        card: isTrial ? NO_CARD : card,
        engine
      };
    }
    case FlowEventKind.PICK_ENGINE:
      return pickEngine({
        flow,
        picked: event.engine,
        facts
      });
    case FlowEventKind.TAKE_KEY: {
      const isWanted = isKeyAccepted({
        card,
        check: event.check
      });
      return isWanted
        ? {
            card: NO_CARD,
            engine: EngineKind.API_KEY
          }
        : flow;
    }
    case FlowEventKind.SIGNED_IN:
      return {
        card: withSignInNotice({
          card,
          notice: SignInNotice.NONE
        }),
        engine
      };
    case FlowEventKind.DISCONNECTED: {
      const isInUse = engine === EngineKind.GOOGLE;
      return isInUse
        ? {
            card: NO_CARD,
            engine: EngineKind.ANONYMOUS
          }
        : flow;
    }
    case FlowEventKind.KEEP_VOICE:
      return keepVoice({
        flow,
        voice: event.voice
      });
    case FlowEventKind.ACCOUNT_FOUND:
      return listAccountVoices(flow);
    default:
      return {
        card: nextCard({
          card,
          event
        }),
        engine
      };
  }
}

// Whether the conversation has to start again on the engine it is on already
function isRenewedBy({ flow, event, facts }: { flow: Flow; event: FlowEvent; facts: FlowFacts }) {
  const isOnAccount = engineToRun(flow) === EngineKind.GOOGLE;
  switch (event.kind) {
    case FlowEventKind.TAKE_KEY:
      return isKeyAccepted({
        card: flow.card,
        check: event.check
      });
    case FlowEventKind.PICK_ENGINE:
      return !facts.isRunning;
    // Who keeps a voice wants to hear it, also when Live stopped behind the card
    case FlowEventKind.KEEP_VOICE:
      return flow.card.kind === CardKind.VOICES && !facts.isRunning;
    case FlowEventKind.ACCOUNT_FOUND:
      return isOnAccount;
    // One that ended for want of a sign-in waits for the person to go on
    case FlowEventKind.SIGNED_IN:
      return isOnAccount && facts.isRunning;
    default:
      return false;
  }
}

export function step(from: { flow: Flow; event: FlowEvent; facts: FlowFacts }) {
  const next: FlowStep = {
    ...moveOn(from),
    isRenewed: isRenewedBy(from)
  };
  return next;
}
