import type { SignInWindow } from "@/google/remote/sign-in-link.ts";
import type { createBrowserProfile } from "@/google/session/sign-in/browser-profile.ts";
import type { createGoogleSignIn } from "@/google/session/sign-in/google-sign-in.ts";
import { createInFlight } from "@/lib/state/in-flight.ts";
import { createMachine } from "@/lib/state/machine.ts";

/** What is done with the browser while no window is up on it. */
export const BrowserState = {
  // Left alone. A window may be up on it, which the window itself knows
  IDLE: "idle",
  // Being emptied for the window that follows
  PREPARING: "preparing",
  // Being emptied, and no window follows: the press was cancelled, or someone signed out
  EMPTYING: "emptying"
} as const;
export type BrowserState = (typeof BrowserState)[keyof typeof BrowserState];

export const BrowserEvent = {
  // Pressed with no window up
  OPEN: "open",
  CANCEL: "cancel",
  // Signed out: what the browser keeps goes too
  FORGET: "forget",
  EMPTIED: "emptied"
} as const;
export type BrowserEvent = (typeof BrowserEvent)[keyof typeof BrowserEvent];

// The events not named leave a state as it is
const NEXT: Record<BrowserState, Partial<Record<BrowserEvent, BrowserState>>> = {
  [BrowserState.IDLE]: {
    [BrowserEvent.OPEN]: BrowserState.PREPARING,
    [BrowserEvent.FORGET]: BrowserState.EMPTYING
  },
  [BrowserState.PREPARING]: {
    [BrowserEvent.CANCEL]: BrowserState.EMPTYING,
    [BrowserEvent.FORGET]: BrowserState.EMPTYING,
    [BrowserEvent.EMPTIED]: BrowserState.IDLE
  },
  [BrowserState.EMPTYING]: {
    [BrowserEvent.OPEN]: BrowserState.PREPARING,
    [BrowserEvent.EMPTIED]: BrowserState.IDLE
  }
};

export function step({ state, event }: { state: BrowserState; event: BrowserEvent }) {
  return NEXT[state][event] ?? state;
}

/**
 * The sign-in window over its browser. Each sign-in starts with an empty browser: beside an account
 * signed in before, Google would count the new one second, and the app's requests would still be made
 * as the first.
 */
export function createSignInWindow({
  signIn,
  profile
}: {
  signIn: Pick<ReturnType<typeof createGoogleSignIn>, "isOpen" | "open" | "cancel">;
  profile: Pick<ReturnType<typeof createBrowserProfile>, "forget">;
}) {
  // Shared by the presses and sign-outs that wait for it; answers whether a window follows
  const emptying = createInFlight(async () => {
    try {
      await profile.forget();
      return browser.state === BrowserState.PREPARING;
    } finally {
      // One that fails is over too. Whoever needs an empty browser from here on has it emptied anew.
      emptying.forget();
      browser.send(BrowserEvent.EMPTIED);
    }
  });
  const browser = createMachine<BrowserState, BrowserEvent>({
    initial: BrowserState.IDLE,
    step,
    stayOf: state => state,
    follow({ last, state }) {
      const isEmptyingDue = last === BrowserState.IDLE && state !== BrowserState.IDLE;
      if (isEmptyingDue) {
        void emptying.ask();
      }
    }
  });

  return {
    /** A window is up or on its way, or its browser is being emptied. */
    get isInUse() {
      return signIn.isOpen || browser.state !== BrowserState.IDLE;
    },
    async open() {
      if (!signIn.isOpen) {
        browser.send(BrowserEvent.OPEN);
        // Cancelled meanwhile: no window then
        const isWindowNext = await emptying.ask();
        if (!isWindowNext) {
          return;
        }
      }

      // One that is up, or that another press has on its way, only comes to the front
      await signIn.open();
    },
    cancel() {
      signIn.cancel();
      browser.send(BrowserEvent.CANCEL);
    },
    async forgetBrowser() {
      signIn.cancel();
      browser.send(BrowserEvent.FORGET);
      await emptying.ask();
    }
  } satisfies SignInWindow & { readonly isInUse: boolean };
}
