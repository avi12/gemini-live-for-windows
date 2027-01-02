import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import type { GoogleAccount } from "@gemini-live/protocol/view";
import { defineMessaging } from "winui-svelte/messaging";
import type { Transport } from "winui-svelte/state/host";

import type { Logger } from "@/google/ports.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { unwrapParsed } from "@/lib/unwrap-parsed.ts";

import { GoogleMessage, signedInSchema } from "./protocol.ts";
import type { GoogleProtocol, SignedIn } from "./protocol.ts";

/** What the UI worker offers over the link. */
export interface SignInWindow {
  open(): Promise<void>;
  cancel(): void;
  forgetBrowser(): Promise<void>;
}

/** One end of the link. It is opened once; what talks over it is made again on each dev hot swap. */
export function openSignInLink({ transport, log }: { transport: Transport; log: Logger }) {
  return defineMessaging<GoogleProtocol>({
    transport,
    onError: error => log.write(`google: ${error.message}`)
  });
}

export type SignInLink = ReturnType<typeof openSignInLink>;

/** The UI worker's end: opens the window, and says when someone signed in. One window is served at a time. */
export function serveSignIn({ link, window, log }: { link: SignInLink; window: SignInWindow; log: Logger }) {
  link.removeAllListeners();
  link.onMessage(GoogleMessage.SIGN_IN, () => window.open());
  link.onMessage(GoogleMessage.CANCEL, () => window.cancel());
  link.onMessage(GoogleMessage.FORGET_BROWSER, () => window.forgetBrowser());
  return {
    signedIn({ cookies, account }: { cookies: readonly BrowserCookie[]; account: GoogleAccount | null }) {
      link
        .sendMessage(GoogleMessage.SIGNED_IN, {
          cookies: cookies.map(cookie => ({
            ...cookie,
            sameSite: cookie.sameSite ?? null,
            expirationDate: cookie.expirationDate ?? null
          })),
          account
        })
        .catch((error: unknown) => log.write(`google: handing over the sign-in failed: ${errorMessage(error)}`));
    },
    closed() {
      link
        .sendMessage(GoogleMessage.WINDOW_CLOSED)
        .catch((error: unknown) => log.write(`google: saying the window closed failed: ${errorMessage(error)}`));
    }
  };
}

/** The main thread's end. */
export function connectSignIn(link: SignInLink) {
  // How often the window was told that nobody waits for it, with no answer yet. Messages keep their
  // order, so a sign-in that comes before the answer was sent before the window heard of it.
  let unanswered = 0;

  function isCalledOff() {
    return unanswered > 0;
  }

  async function callOff(call: () => Promise<void>) {
    unanswered += 1;
    try {
      await call();
    } finally {
      unanswered -= 1;
    }
  }

  return {
    open: () => link.sendMessage(GoogleMessage.SIGN_IN),
    cancel: () => callOff(() => link.sendMessage(GoogleMessage.CANCEL)),
    forgetBrowser: () => callOff(() => link.sendMessage(GoogleMessage.FORGET_BROWSER)),
    /**
     * Hears of the sign-ins somebody still waits for. One listener at a time: the pill controller's, which
     * lets go before the next one is built.
     */
    onSignedIn: (listener: (signedIn: SignedIn) => void) =>
      link.onMessage(GoogleMessage.SIGNED_IN, message => {
        if (isCalledOff()) {
          return;
        }

        listener(unwrapParsed(signedInSchema.safeParse(message.data)));
      }),
    /** Hears of a window that closed with nobody signed in, while somebody still waits for it. One listener too. */
    onClosed: (listener: () => void) =>
      link.onMessage(GoogleMessage.WINDOW_CLOSED, () => {
        if (!isCalledOff()) {
          listener();
        }
      })
  };
}
