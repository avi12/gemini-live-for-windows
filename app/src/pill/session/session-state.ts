import { REST_GLOW } from "@gemini-live/protocol/view";

import type { EngineKind, LiveEngine } from "@/contracts/live-engine.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext, PillState } from "@/pill/context.ts";
import { CardKind } from "@/pill/flow/flow.ts";
import type { MicEvent } from "@/pill/session/state/mic.ts";
import { isMicShut, MicEventKind, stepMic } from "@/pill/session/state/mic.ts";
import type { Session, SessionEvent } from "@/pill/session/state/session.ts";
import { engineOf, isListening, SessionEventKind, SessionKind, stepSession } from "@/pill/session/state/session.ts";

// The only place that changes the conversation's state and the microphone's. What belongs to the change
// itself is done here too; what follows from the state is done once the turn it is part of is complete.

// A card (the ways to connect, the voices) has the transcript's place. The one answer the microphone, its
// button and the view read.
export function isCardOpen({ card }: PillState) {
  return card.kind !== CardKind.NONE;
}

// The pill's own window has the keyboard, or is about to: its text is being selected, or the key box is up.
// The window can be activated then, and the app underneath must not be given the keyboard back.
export function isKeyboardTaken({ card, isFocusable }: PillState) {
  return isFocusable || card.kind === CardKind.KEY;
}

// Never rejects: one that won't go quietly must not keep the next from starting
async function letGo({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  try {
    await engine.dispose();
  } catch (error) {
    context.deps.log(`disposing the conversation failed: ${errorMessage(error)}`);
  }
}

// What belongs to a conversation comes and goes with it, whichever event did it
function followConversation({ context, last }: { context: PillContext; last: Session }) {
  const { state, deps } = context;
  const lastEngine = engineOf(last);
  const engine = engineOf(state.session);
  if (engine === lastEngine) {
    return;
  }

  if (lastEngine) {
    deps.shareBorder.hideBorder();
    state.glow = REST_GLOW;
    state.conversationGone = letGo({
      context,
      engine: lastEngine
    });
  }

  if (engine) {
    deps.shareBorder.cover(engine.monitor);
  }
}

export function moveMic({ context, event }: { context: PillContext; event: MicEvent }) {
  const { state } = context;
  const last = state.mic;
  state.mic = stepMic({
    mic: last,
    event
  });

  const isMoved = state.mic !== last;
  if (isMoved) {
    context.changed();
  }
}

// Takes the conversation on by one event. An engine that is no longer the conversation is always let go.
export function moveSession({ context, event }: { context: PillContext; event: SessionEvent }) {
  const { state } = context;
  context.inOneTurn(() => {
    const last = state.session;
    state.session = stepSession({
      session: last,
      event
    });

    const isMoved = state.session !== last;
    if (!isMoved) {
      return;
    }

    // Once per start: whoever opens the microphone while it connects has said what they want
    const isStartedNow = state.session.kind === SessionKind.STARTING && last.kind !== SessionKind.STARTING;
    if (isStartedNow) {
      moveMic({
        context,
        event: {
          kind: MicEventKind.HOLD
        }
      });
    }

    followConversation({
      context,
      last
    });
    context.changed();
  });
}

// The pill stays up with no conversation, and says why
export function stopSession({
  context,
  ranOn,
  status,
  detail = ""
}: {
  context: PillContext;
  ranOn: EngineKind;
  status: string;
  detail?: string;
}) {
  moveSession({
    context,
    event: {
      kind: SessionEventKind.STOP,
      ranOn,
      words: {
        status,
        detail
      }
    }
  });
}

// Shuts the microphone while a card is open, opens a held one once Gemini listens with no card in the
// way, and has the running conversation hear what it says. Runs on every change of the state, so no way
// of opening or closing a card, and no new conversation, can miss it.
export function followCards(context: PillContext) {
  const { state } = context;
  if (isCardOpen(state)) {
    moveMic({
      context,
      event: {
        kind: MicEventKind.HOLD
      }
    });
  } else if (isListening(state.session)) {
    moveMic({
      context,
      event: {
        kind: MicEventKind.RELEASE
      }
    });
  }

  const { conversation } = state;
  const isShut = isMicShut(state.mic);
  const isToldOtherwise = conversation !== undefined && conversation.isMuted !== isShut;
  if (isToldOtherwise) {
    conversation.isMuted = isShut;
  }
}

// The person's own mute and unmute. Not while a card is open: the microphone is shut then, whatever asks
// for it.
export function setMuted({ context, isMuted }: { context: PillContext; isMuted: boolean }) {
  if (isCardOpen(context.state)) {
    return;
  }

  moveMic({
    context,
    event: {
      kind: MicEventKind.CHOOSE,
      isMuted
    }
  });
}
