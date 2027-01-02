import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import type { GoogleAccount } from "@gemini-live/protocol/view";

// The sign-in window's life as one state. `step` says what every event makes of it, and is the only
// place that does; the window itself follows the state.

export const SignInKind = {
  CLOSED: "closed",
  // Asked for, with the window on its way
  OPENING: "opening",
  // The person signs in in the window
  SIGNING_IN: "signingIn",
  // They have, and the window asks Google who they are
  NAMING: "naming"
} as const;

/** The sign-in window, as far as its state drives it. */
export interface SignInWindow {
  bringToFront(): void;
  // The browser in it goes too
  close(): void;
}

export type SignInState =
  | { kind: typeof SignInKind.CLOSED | typeof SignInKind.OPENING }
  | {
      kind: typeof SignInKind.SIGNING_IN;
      window: SignInWindow;
    }
  | {
      kind: typeof SignInKind.NAMING;
      window: SignInWindow;
      cookies: readonly BrowserCookie[];
    };

/** What a finished sign-in leaves. */
interface FinishedSignIn {
  cookies: readonly BrowserCookie[];
  // Null when Google did not say who it is
  account: GoogleAccount | null;
}

export const SignInEventKind = {
  OPEN: "open",
  // Not wanted any more, or it could not open
  CANCEL: "cancel",
  SHOWN: "shown",
  // Google let the person in
  SIGNED_IN: "signedIn",
  // Google said who they are, or did not in time
  NAMED: "named",
  // By the person
  WINDOW_CLOSED: "windowClosed"
} as const;

type WindowEvent =
  | {
      kind: typeof SignInEventKind.SIGNED_IN;
      window: SignInWindow;
      cookies: readonly BrowserCookie[];
    }
  | {
      kind: typeof SignInEventKind.NAMED;
      window: SignInWindow;
      account: GoogleAccount | null;
    }
  | {
      kind: typeof SignInEventKind.WINDOW_CLOSED;
      window: SignInWindow;
    };

export type SignInEvent =
  | { kind: typeof SignInEventKind.OPEN | typeof SignInEventKind.CANCEL }
  | {
      kind: typeof SignInEventKind.SHOWN;
      window: SignInWindow;
    }
  | WindowEvent;

export interface SignInStep {
  state: SignInState;
  // Handed on once, by the step that finishes it
  finished: FinishedSignIn | null;
}

export const NO_WINDOW: SignInStep = {
  state: {
    kind: SignInKind.CLOSED
  },
  finished: null
};

function movedTo(state: SignInState) {
  const next: SignInStep = {
    state,
    finished: null
  };
  return next;
}

/** The window on show; undefined when there is none. */
export function windowOf(state: SignInState) {
  return "window" in state ? state.window : undefined;
}

// What a window says is passed over once it is not the one on show
function stepWindow({ state, event }: { state: SignInState; event: WindowEvent }) {
  const isOnShow = windowOf(state) === event.window;
  if (!isOnShow) {
    return movedTo(state);
  }

  if (event.kind === SignInEventKind.SIGNED_IN) {
    return state.kind === SignInKind.SIGNING_IN
      ? movedTo({
          kind: SignInKind.NAMING,
          window: event.window,
          cookies: event.cookies
        })
      : movedTo(state);
  }

  const isNaming = state.kind === SignInKind.NAMING;
  if (isNaming) {
    // Whoever closes the window by now has signed in all the same, only not been named
    const next: SignInStep = {
      state: {
        kind: SignInKind.CLOSED
      },
      finished: {
        cookies: state.cookies,
        account: event.kind === SignInEventKind.NAMED ? event.account : null
      }
    };
    return next;
  }

  return movedTo(event.kind === SignInEventKind.WINDOW_CLOSED ? { kind: SignInKind.CLOSED } : state);
}

export function step({ state, event }: { state: SignInState; event: SignInEvent }) {
  switch (event.kind) {
    case SignInEventKind.OPEN:
      return movedTo(state.kind === SignInKind.CLOSED ? { kind: SignInKind.OPENING } : state);
    case SignInEventKind.CANCEL:
      return movedTo({ kind: SignInKind.CLOSED });
    case SignInEventKind.SHOWN:
      return movedTo(
        state.kind === SignInKind.OPENING
          ? {
              kind: SignInKind.SIGNING_IN,
              window: event.window
            }
          : state
      );
    default:
      return stepWindow({
        state,
        event
      });
  }
}
