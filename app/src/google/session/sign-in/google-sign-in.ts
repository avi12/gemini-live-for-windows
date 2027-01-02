import { setTimeout } from "node:timers/promises";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import type { GoogleAccount } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

import type { Logger } from "@/google/ports.ts";
import { hasSession } from "@/google/session/cookies.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { createMachine } from "@/lib/state/machine.ts";

import { parseAccountButton, READ_ACCOUNT_SCRIPT } from "./read-account.ts";
import { loadSignInHost, type SignInHost, type SignInHostOptions, type SignInPage } from "./sign-in-host.ts";
import {
  NO_WINDOW,
  type SignInEvent,
  SignInEventKind,
  SignInKind,
  type SignInStep,
  step,
  windowOf
} from "./sign-in-state.ts";

const SIGN_IN_URL = "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fgemini.google.com%2Fapp";
const GEMINI_HOST = "gemini.google.com";

const HTTPS_PROTOCOL = "https:";
const ACCOUNT_PAGE_URL = "https://www.google.com/";
const ACCOUNT_WAIT_MILLISECONDS = 8000;
const ACCOUNT_POLL_MILLISECONDS = 400;

// An https address on Gemini: where Google redirects back to after a completed sign-in
export const signInCompleteUriSchema = z
  .string()
  .refine(uri => {
    const parsed = URL.parse(uri);
    return parsed?.protocol === HTTPS_PROTOCOL && parsed.hostname === GEMINI_HOST;
  })
  .brand<"SignInCompleteUri">();
type SignInCompleteUri = z.infer<typeof signInCompleteUriSchema>;

// True once Google redirects back to Gemini after a completed sign-in
export function isSignInCompleteUri(uri: string): uri is SignInCompleteUri {
  return signInCompleteUriSchema.safeParse(uri).success;
}

// Google's home page draws an account button (name and picture) once it has loaded, which the Gemini
// surface the sign-in lands on does not: the window goes there, and is asked until the button is there.
// A page that never shows one gives null after the wait, so the sign-in itself never hangs on it.
async function findAccount({ page, signal, log }: { page: SignInPage; signal: AbortSignal; log: Logger }) {
  page.navigate(ACCOUNT_PAGE_URL);
  const deadline = Date.now() + ACCOUNT_WAIT_MILLISECONDS;
  while (!signal.aborted && Date.now() < deadline) {
    try {
      const account = parseAccountButton(JSON.parse(await page.executeScriptAsync(READ_ACCOUNT_SCRIPT)));
      if (account) {
        return account;
      }
    } catch (error) {
      log.write(`google sign-in: reading the account failed: ${errorMessage(error)}`);
    }

    await setTimeout(ACCOUNT_POLL_MILLISECONDS);
  }

  log.write("google sign-in: the page showed no account button");
  return null;
}

// Opens a visible WebView2 window to sign in to Google with: the app's only web page. Once Google
// redirects back to gemini.google.com with a live session, the window and its browser close and the
// auth cookies go to `onSignedIn`; every request after that is made without a page. A window that goes
// with nobody signed in is told to `onClosed`.
export function createGoogleSignIn({
  profileDir,
  isDebugging,
  onSignedIn,
  onClosed,
  log,
  loadHost = loadSignInHost
}: SignInHostOptions & {
  onSignedIn: (cookies: readonly BrowserCookie[], account: GoogleAccount | null) => void;
  onClosed: () => void;
  loadHost?: (options: SignInHostOptions) => Promise<() => SignInHost>;
}) {
  // A window the state leaves closes, and a sign-in it finishes is handed on. Each state has a signal of
  // its own, so work for a window that was closed, or has moved on, sees that it is over.
  const signIn = createMachine<SignInStep, SignInEvent>({
    initial: NO_WINDOW,
    step: ({ state: { state }, event }) =>
      step({
        state,
        event
      }),
    stayOf: ({ state }) => state,
    follow({ last, state: { state, finished } }) {
      const shown = windowOf(last.state);
      if (shown !== windowOf(state)) {
        shown?.close();
      }

      if (finished) {
        onSignedIn(finished.cookies, finished.account);
        return;
      }

      const isGone = shown !== undefined && state.kind === SignInKind.CLOSED;
      if (isGone) {
        onClosed();
      }
    }
  });

  function isOpen() {
    return signIn.state.state.kind !== SignInKind.CLOSED;
  }

  // Asks Google who just signed in (its list of accounts, in this same window), then hands the cookies
  // and the account on; an answer that does not come leaves the account unknown
  async function takeSignIn({ host, page, signal }: { host: SignInHost; page: SignInPage; signal: AbortSignal }) {
    const cookies = await host.readCookies();
    // Another page that loaded meanwhile may have been first
    const isSignedIn = !signal.aborted && hasSession(cookies);
    if (!isSignedIn) {
      return;
    }

    log.write(`google sign-in: captured ${cookies.length} auth cookies`);
    signIn.send({
      kind: SignInEventKind.SIGNED_IN,
      window: host,
      cookies
    });
    const account = await findAccount({
      page,
      signal: signIn.signal,
      log
    });
    signIn.send({
      kind: SignInEventKind.NAMED,
      window: host,
      account
    });
  }

  // For as long as the person signs in in the window, which the signal says
  async function startSignIn({ host, signal }: { host: SignInHost; signal: AbortSignal }) {
    host.onClosed(() =>
      signIn.send({
        kind: SignInEventKind.WINDOW_CLOSED,
        window: host
      })
    );
    host.bringToFront();
    const page = await host.startBrowser();
    if (signal.aborted) {
      return;
    }

    page.onNavigationCompleted(() => {
      const isAtGemini = !signal.aborted && isSignInCompleteUri(page.source);
      if (!isAtGemini) {
        return;
      }

      void takeSignIn({
        host,
        page,
        signal
      }).catch((error: unknown) => log.write(`google sign-in: reading cookies failed: ${errorMessage(error)}`));
    });
    page.navigate(SIGN_IN_URL);
  }

  async function open() {
    if (isOpen()) {
      windowOf(signIn.state.state)?.bringToFront();
      return;
    }

    signIn.send({ kind: SignInEventKind.OPEN });
    let { signal } = signIn;
    try {
      const openHost = await loadHost({
        profileDir,
        isDebugging,
        log
      });
      // Cancelled meanwhile: no window then
      if (signal.aborted) {
        return;
      }

      const host = openHost();
      signIn.send({
        kind: SignInEventKind.SHOWN,
        window: host
      });
      ({ signal } = signIn);
      await startSignIn({
        host,
        signal
      });
    } catch (error) {
      log.write(`google sign-in: failed to open: ${errorMessage(error)}`);

      // Nobody waits any more for one that was cancelled or closed
      if (signal.aborted) {
        return;
      }

      signIn.send({ kind: SignInEventKind.CANCEL });
      throw error;
    }
  }

  return {
    get isOpen() {
      return isOpen();
    },
    open,
    cancel() {
      signIn.send({ kind: SignInEventKind.CANCEL });
    }
  };
}
