import type { KeyCard } from "@/pill/flow/key-card.ts";
import type { VoiceList } from "@/pill/flow/voice-list.ts";

// The cards that can have the transcript's place, and what each says. One is up at a time.

export const CardKind = {
  NONE: "none",
  // The ways to connect, to pick from
  WAYS: "ways",
  // One way's steps, opened beneath its row
  SIGN_IN: "signIn",
  KEY: "key",
  VOICES: "voices"
} as const;

export interface VoicesCard {
  kind: typeof CardKind.VOICES;
  list: VoiceList;
  // The sign-in window is open for more voices
  isAdding: boolean;
  // The account's voices are listed while Live is connected another way: the list of what it has there,
  // which may still be on its way. Null when the card lists what Live is connected by.
  trialOver: VoiceList | null;
}

interface WaysCard {
  kind: typeof CardKind.WAYS;
  // Opened by the person, so it can be left; the others are there because something is missing
  isByPerson: boolean;
}

// What the sign-in step has to say beside how to sign in
export const SignInNotice = {
  NONE: "none",
  // The sign-in window was asked for and would not open
  WINDOW_FAILED: "windowFailed",
  // Google no longer takes the sign-in that was saved here
  ENDED: "ended"
} as const;
export type SignInNotice = (typeof SignInNotice)[keyof typeof SignInNotice];

export interface SignInCard {
  kind: typeof CardKind.SIGN_IN;
  isByPerson: boolean;
  notice: SignInNotice;
}

type ConnectCard = WaysCard | SignInCard | KeyCard;

export type Card = { kind: typeof CardKind.NONE } | ConnectCard | VoicesCard;

export const NO_CARD: Card = { kind: CardKind.NONE };

export function isConnectCard(card: Card): card is ConnectCard {
  return card.kind !== CardKind.NONE && card.kind !== CardKind.VOICES;
}

// A sign-in would have somewhere to go: the sign-in step, or the voices that wait for the account's
export function isWaitingForSignIn(card: Card) {
  return card.kind === CardKind.SIGN_IN || (card.kind === CardKind.VOICES && card.isAdding);
}
