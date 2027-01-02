import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind } from "@/contracts/live-engine.ts";

const NO_ACCOUNT_HINT = "Open the gear menu › Account to sign in with Google or use an API key.";
const ACCOUNT_HINT = "Open the gear menu › Account to go on with no account or an API key.";

// Said where the conversation stopped and on the card that signs in again
export const SIGN_IN_ENDED_WORDS = "Google ended your sign-in. Sign in again to use your account.";

// What the pill says for each way a session can end, whichever connection it was
const WORDS = {
  [AnonymousFailure.UNREACHABLE]: "Can't reach Gemini. Check the connection and press Win+C to try again.",
  [AnonymousFailure.SEND_REFUSED]: "Gemini stopped accepting what you said. Press Win+C to start again.",
  [AnonymousFailure.SESSION_ERROR]: "Gemini ended the session with an error. Press Win+C to start again.",
  [AnonymousFailure.SESSION_CLOSED]: "Gemini closed the session. Press Win+C to start again."
} as const;

// Google's robot check and a sign-in wall are said as they are, never worked around
const NO_ACCOUNT_WORDS = {
  ...WORDS,
  [AnonymousFailure.ROBOT_CHECK]: `Google is checking this connection and paused Live with no account. Try again later. ${NO_ACCOUNT_HINT}`,
  [AnonymousFailure.SIGN_IN_REQUIRED]: `Google now asks for a sign-in to use Live. ${NO_ACCOUNT_HINT}`,
  [AnonymousFailure.UNEXPECTED_RESPONSE]: `Gemini answered in a way this app doesn't know. ${NO_ACCOUNT_HINT}`,
  [AnonymousFailure.SETUP_REJECTED]: `Gemini refused to start Live with no account. ${NO_ACCOUNT_HINT}`
} as const satisfies Record<AnonymousFailure, string>;

const ACCOUNT_WORDS = {
  ...WORDS,
  [AnonymousFailure.ROBOT_CHECK]: `Google is checking this connection and paused Live. Try again later. ${ACCOUNT_HINT}`,
  [AnonymousFailure.SIGN_IN_REQUIRED]: SIGN_IN_ENDED_WORDS,
  [AnonymousFailure.UNEXPECTED_RESPONSE]: `Gemini answered in a way this app doesn't know. ${ACCOUNT_HINT}`,
  [AnonymousFailure.SETUP_REJECTED]: `Gemini refused to start Live with this account. ${ACCOUNT_HINT}`
} as const satisfies Record<AnonymousFailure, string>;

const FAILURES = Object.values(AnonymousFailure);

/**
 * Which of the direct connection's failures a reason is. An engine ends with the bare failure, a failed
 * start with "failure: detail"; anything else is not ours.
 */
export function failureOf(reason: string) {
  return FAILURES.find(value => reason === value || reason.startsWith(`${value}:`));
}

/** The failure in words; undefined for a reason that is not the direct connection's. */
export function failureWords({ reason, kind }: { reason: string; kind: EngineKind }) {
  const failure = failureOf(reason);
  if (!failure) {
    return undefined;
  }

  return kind === EngineKind.GOOGLE ? ACCOUNT_WORDS[failure] : NO_ACCOUNT_WORDS[failure];
}
