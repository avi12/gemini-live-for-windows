import type { CardKind } from "@/pill/flow/card.ts";

// What the key card says about the key in its box. It is part of the card, so it goes when the card does.

export const KeyCheckKind = {
  // Gemini Live is asked whether it takes the key
  CHECKING: "checking",
  ACCEPTED: "accepted",
  REFUSED: "refused"
} as const;

// Every check is its own object, so an answer to an older one is told apart by identity
export interface KeyChecking {
  kind: typeof KeyCheckKind.CHECKING;
}

export type KeyCheck =
  | KeyChecking
  | {
      kind: typeof KeyCheckKind.ACCEPTED;
      // The check this answers, which the key is then saved by
      answered: KeyChecking;
    }
  | {
      kind: typeof KeyCheckKind.REFUSED;
      problem: string;
    };

export interface KeyCard {
  kind: typeof CardKind.KEY;
  isByPerson: boolean;
  // Null while there is nothing to say about the key
  check: KeyCheck | null;
}

// The card once Gemini Live answered a check. While one runs the key may be changed again, and the answer
// for the old key must not be shown against the new one.
export function answeredKey({ card, check, problem }: { card: KeyCard; check: KeyChecking; problem: string | null }) {
  if (card.check !== check) {
    return card;
  }

  const answer: KeyCheck =
    problem === null
      ? {
          kind: KeyCheckKind.ACCEPTED,
          answered: check
        }
      : {
          kind: KeyCheckKind.REFUSED,
          problem
        };
  const next: KeyCard = {
    ...card,
    check: answer
  };
  return next;
}
