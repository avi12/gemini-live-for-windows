import { CardKind, isConnectCard, NO_CARD, SignInNotice } from "@/pill/flow/card.ts";
import type { Card, SignInCard } from "@/pill/flow/card.ts";
import { FlowEventKind } from "@/pill/flow/flow-event.ts";
import type { CardEvent } from "@/pill/flow/flow-event.ts";
import { answeredKey } from "@/pill/flow/key-card.ts";
import type { KeyCard } from "@/pill/flow/key-card.ts";
import { unfilledList } from "@/pill/flow/voice-list.ts";

// What an event makes of the card alone. Those that can also change what Live is connected by are in flow.ts.

// A way's steps keep who opened the card; pressed with no card up, the person did
function isOpenedByPerson(card: Card) {
  return isConnectCard(card) ? card.isByPerson : true;
}

// Each asking for the window starts with nothing said about the one before
function openSignIn({ isByPerson, notice = SignInNotice.NONE }: { isByPerson: boolean; notice?: SignInNotice }) {
  const next: SignInCard = {
    kind: CardKind.SIGN_IN,
    isByPerson,
    notice
  };
  return next;
}

/** The sign-in step with this to say. Any other card has nothing to say about a sign-in. */
export function withSignInNotice({ card, notice }: { card: Card; notice: SignInNotice }) {
  return card.kind === CardKind.SIGN_IN
    ? {
        ...card,
        notice
      }
    : card;
}

// Asked for again, the key card keeps what it says about the key
function openKey({ card, isByPerson }: { card: Card; isByPerson: boolean }) {
  const next: KeyCard = {
    kind: CardKind.KEY,
    isByPerson,
    check: card.kind === CardKind.KEY ? card.check : null
  };
  return next;
}

// From a way's steps back to the ways
function closeSteps(card: Card) {
  if (!isConnectCard(card)) {
    return card;
  }

  return {
    kind: CardKind.WAYS,
    isByPerson: card.isByPerson
  };
}

// Nothing is missing any more. A card the person opened is theirs to close, and so is a sign-in
function withoutWhatWasMissing(card: Card) {
  const isOver = isConnectCard(card) && !card.isByPerson && card.kind !== CardKind.SIGN_IN;
  return isOver ? NO_CARD : card;
}

// The voices wait for no sign-in any more, and can be added to again
function withoutWait(card: Card) {
  return card.kind === CardKind.VOICES
    ? {
        ...card,
        isAdding: false
      }
    : card;
}

// The card that waits for the sign-in window stays, to say that it would not open and to ask again
function withoutWindow(card: Card) {
  return withSignInNotice({
    card: withoutWait(card),
    notice: SignInNotice.WINDOW_FAILED
  });
}

// What is said about the key goes with the card: passed over once the card is gone
function stepKey({
  card,
  event
}: {
  card: Card;
  event: Extract<CardEvent, { kind: typeof FlowEventKind.KEY_CHANGED | typeof FlowEventKind.KEY_ANSWERED }>;
}) {
  if (card.kind !== CardKind.KEY) {
    return card;
  }

  if (event.kind === FlowEventKind.KEY_ANSWERED) {
    const { check, problem } = event;
    return answeredKey({
      card,
      check,
      problem
    });
  }

  return {
    ...card,
    check: event.check
  };
}

// More voices wait for a sign-in, unless the card is gone
function waitForSignIn(card: Card) {
  return card.kind === CardKind.VOICES
    ? {
        ...card,
        isAdding: true
      }
    : card;
}

/** The card after an event that changes nothing but the card. */
export function nextCard({ card, event }: { card: Card; event: CardEvent }) {
  switch (event.kind) {
    // At a start whatever was missing is looked at anew. Each way out closes its own card only: a press
    // that lands late must not take away the next one
    case FlowEventKind.START:
    case FlowEventKind.LEAVE_WAYS:
      return isConnectCard(card) ? NO_CARD : card;
    case FlowEventKind.CLOSE_VOICES:
      return card.kind === CardKind.VOICES ? NO_CARD : card;
    case FlowEventKind.CLOSE_STEPS:
      return closeSteps(card);
    case FlowEventKind.LISTENING:
      return withoutWhatWasMissing(card);
    case FlowEventKind.OPEN_WAYS:
      return {
        kind: CardKind.WAYS,
        isByPerson: true
      };
    case FlowEventKind.OPEN_SIGN_IN:
      return openSignIn({ isByPerson: isOpenedByPerson(card) });
    case FlowEventKind.SIGN_IN_ENDED:
      return openSignIn({
        isByPerson: false,
        notice: SignInNotice.ENDED
      });
    case FlowEventKind.SIGN_IN_FOUND_ENDED:
      return withSignInNotice({
        card,
        notice: SignInNotice.ENDED
      });
    case FlowEventKind.SIGN_IN_FAILED:
      return withoutWindow(card);
    case FlowEventKind.SIGN_IN_CLOSED:
      return withoutWait(card);
    case FlowEventKind.SIGN_IN_NEEDED:
      return waitForSignIn(card);
    case FlowEventKind.OPEN_KEY:
      return openKey({
        card,
        isByPerson: isOpenedByPerson(card)
      });
    case FlowEventKind.KEY_MISSING:
      return openKey({
        card,
        isByPerson: false
      });
    case FlowEventKind.KEY_CHANGED:
    case FlowEventKind.KEY_ANSWERED:
      return stepKey({
        card,
        event
      });
    case FlowEventKind.OPEN_VOICES:
      return {
        kind: CardKind.VOICES,
        list: unfilledList(),
        isAdding: false,
        trialOver: null
      };
  }
}
