import type { EngineKind } from "@/contracts/live-engine.ts";
import type { KeyChecking } from "@/pill/flow/key-card.ts";

// Everything that can happen to the pill's flow. flow.ts says what each makes of it.

export const FlowEventKind = {
  // The pill is brought up, and put away
  START: "start",
  END: "end",
  // The conversation listens
  LISTENING: "listening",
  OPEN_WAYS: "openWays",
  OPEN_SIGN_IN: "openSignIn",
  OPEN_KEY: "openKey",
  // From a way's steps back to the ways
  CLOSE_STEPS: "closeSteps",
  // Off the connect card, with nothing changed
  LEAVE_WAYS: "leaveWays",
  PICK_ENGINE: "pickEngine",
  // The box holds another key, which is being checked, or nothing
  KEY_CHANGED: "keyChanged",
  KEY_ANSWERED: "keyAnswered",
  // The accepted key is saved, and Live can go on with it
  TAKE_KEY: "takeKey",
  // Somebody signed in, in the window
  SIGNED_IN: "signedIn",
  DISCONNECTED: "disconnected",
  // Live cannot go on by itself
  KEY_MISSING: "keyMissing",
  SIGN_IN_ENDED: "signInEnded",
  // Google was asked about the saved sign-in, which Live does not run on, and has ended it
  SIGN_IN_FOUND_ENDED: "signInFoundEnded",
  OPEN_VOICES: "openVoices",
  CLOSE_VOICES: "closeVoices",
  KEEP_VOICE: "keepVoice",
  // "Add more voices" found an account Google takes, or needs a sign-in first
  ACCOUNT_FOUND: "accountFound",
  SIGN_IN_NEEDED: "signInNeeded",
  // The sign-in window would not open, whichever card asked for it
  SIGN_IN_FAILED: "signInFailed",
  // The person closed it before they signed in
  SIGN_IN_CLOSED: "signInClosed"
} as const;
type FlowEventKind = (typeof FlowEventKind)[keyof typeof FlowEventKind];

type PlainEventKind = Exclude<
  FlowEventKind,
  | typeof FlowEventKind.PICK_ENGINE
  | typeof FlowEventKind.KEEP_VOICE
  | typeof FlowEventKind.KEY_CHANGED
  | typeof FlowEventKind.KEY_ANSWERED
  | typeof FlowEventKind.TAKE_KEY
>;

// One member for each kind, so that a list of kinds can be taken out below
type PlainEvent = { [Kind in PlainEventKind]: { kind: Kind } }[PlainEventKind];

export type FlowEvent =
  | PlainEvent
  | {
      kind: typeof FlowEventKind.KEY_CHANGED;
      check: KeyChecking | null;
    }
  | {
      kind: typeof FlowEventKind.KEY_ANSWERED;
      check: KeyChecking;
      // Why the key was not taken; null when it was
      problem: string | null;
    }
  | {
      kind: typeof FlowEventKind.TAKE_KEY;
      // The one that accepted the key
      check: KeyChecking;
    }
  | {
      kind: typeof FlowEventKind.PICK_ENGINE;
      engine: EngineKind;
    }
  | {
      kind: typeof FlowEventKind.KEEP_VOICE;
      voice: string;
    };

/** Those that change nothing but the card; the others can change what Live is connected by as well. */
export type CardEvent = Exclude<
  FlowEvent,
  {
    kind:
      | typeof FlowEventKind.END
      | typeof FlowEventKind.PICK_ENGINE
      | typeof FlowEventKind.TAKE_KEY
      | typeof FlowEventKind.SIGNED_IN
      | typeof FlowEventKind.DISCONNECTED
      | typeof FlowEventKind.KEEP_VOICE
      | typeof FlowEventKind.ACCOUNT_FOUND;
  }
>;
