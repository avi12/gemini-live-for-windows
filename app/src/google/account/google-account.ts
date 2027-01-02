import { createHash } from "node:crypto";

import { ROTATE_COOKIES_URL } from "@gemini-live/protocol/google-session";
import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { AnonymousError, AnonymousFailure, APP_ORIGIN, REQUEST_TIMEOUT_MS } from "@/anonymous/session/constants.ts";
import type { HttpFetch } from "@/anonymous/session/http.ts";
import { readPageOverHttps } from "@/anonymous/session/page-reader.ts";
import { createTokenProvider, type TokenProvider } from "@/anonymous/session/tokens.ts";
import {
  type AccountEvent,
  AccountEventKind,
  AccountKind,
  type AccountState,
  cookiesOf,
  step,
  UNREAD_ACCOUNT
} from "@/google/account/account-state.ts";
import { isSentTo, namesSetBy } from "@/google/account/set-cookie.ts";
import type { Logger } from "@/google/ports.ts";
import { hasSession, type SessionStore } from "@/google/session/cookies.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { createInFlight } from "@/lib/state/in-flight.ts";
import { createMachine } from "@/lib/state/machine.ts";
import { createQueue } from "@/lib/state/queue.ts";

const MS_PER_SECOND = 1000;
const ACCOUNTS_ORIGIN = "https://accounts.google.com";
// What Google's own pages post to have the short-lived cookies renewed
const ROTATE_BODY = '[000,"-0000000000000000000"]';
// How often they do it
const ROTATE_EVERY_MS = 10 * 60 * 1000;

// The cookies Google's pages sign each request with, by the name of the proof made from it
const PROOFS = [
  {
    scheme: "SAPISIDHASH",
    cookie: "SAPISID"
  },
  {
    scheme: "SAPISID1PHASH",
    cookie: "__Secure-1PAPISID"
  },
  {
    scheme: "SAPISID3PHASH",
    cookie: "__Secure-3PAPISID"
  }
] as const;

type ReadPage = (headers: Record<string, string>) => Promise<Response>;

function noSession() {
  return new AnonymousError(AnonymousFailure.SIGN_IN_REQUIRED, "no Google sign-in");
}

// The page is answered even to a sign-in Google no longer takes, as to a visitor; only a signed-in one
// holds the token the account's own requests need
function requireSignedIn(tokens: TokenProvider) {
  return {
    async get() {
      const values = await tokens.get();
      if (!values.requestToken) {
        tokens.clear();
        throw noSession();
      }

      return values;
    },
    clear: () => tokens.clear()
  } satisfies TokenProvider;
}

/**
 * The Google account as plain web requests carry it: the cookies the sign-in window left, sent as a
 * browser would and kept up to date from Google's answers. No page is involved.
 */
export function createGoogleAccount({
  store,
  log,
  fetch: request = globalThis.fetch,
  readPage = readPageOverHttps,
  now = Date.now
}: {
  store: SessionStore;
  log: Logger;
  fetch?: HttpFetch;
  readPage?: ReadPage;
  now?: () => number;
}) {
  const reading = createInFlight(() => store.load());
  const saves = createQueue();
  // Each account has page values and a renewal of its own, so whatever still goes on for the last one
  // ends there. Its signal is aborted with it, for whoever waits for an answer.
  const account = createMachine<AccountState, AccountEvent>({
    initial: UNREAD_ACCOUNT,
    step,
    stayOf: ({ holder }) => holder,
    follow({ last, state, signal }) {
      const isReplaced = last.holder !== state.holder;
      if (isReplaced) {
        page = openPage(signal);
      }
    }
  });
  let page = openPage(account.signal);

  // The sign-in saved on this PC, before the first request
  async function load() {
    const isRead = account.state.kind === AccountKind.READ;
    if (isRead) {
      return;
    }

    account.send({
      kind: AccountEventKind.LOADED,
      cookies: await reading.ask()
    });
  }

  // What is saved is what holds when its turn comes, so the last one leaves nothing behind
  async function save() {
    try {
      await saves.run(() => store.save(cookiesOf(account.state)));
    } catch (error) {
      log.write(`google: saving the sign-in failed: ${errorMessage(error)}`);
    }
  }

  function cookieHeader(url: URL) {
    return cookiesOf(account.state)
      .filter(cookie =>
        isSentTo({
          cookie,
          url,
          nowMs: now()
        })
      )
      .map(({ name, value }) => `${name}=${value}`)
      .join("; ");
  }

  // What Google renews is for the account it was asked with, and for nobody once that has left
  function absorb({ signal, response, url }: { signal: AbortSignal; response: Response; url: URL }) {
    if (signal.aborted) {
      return;
    }

    account.send({
      kind: AccountEventKind.RENEWED,
      lines: response.headers.getSetCookie(),
      host: url.hostname,
      nowMs: now()
    });
  }

  // As whoever has the account at this moment
  async function requestNow(...[address, init = {}]: Parameters<HttpFetch>) {
    const { signal } = account;
    const url = new URL(address);
    const headers = new Headers(init.headers);
    headers.set("cookie", cookieHeader(url));
    const response = await request(address, {
      ...init,
      headers
    });
    absorb({
      signal,
      response,
      url
    });
    return response;
  }

  async function accountFetch(...args: Parameters<HttpFetch>) {
    await load();
    return requestNow(...args);
  }

  // Renewed as a browser does while the account is in use; a failure leaves the cookies as they are.
  // Answers whether Google took it.
  async function rotateCookies() {
    try {
      const response = await requestNow(ROTATE_COOKIES_URL, {
        method: "POST",
        redirect: "manual",
        headers: {
          origin: ACCOUNTS_ORIGIN,
          "content-type": "application/json"
        },
        body: ROTATE_BODY,
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      await response.arrayBuffer();
      // Google stops taking the cookies it has renewed, so the new ones must outlive a crash from here on
      await save();
      // Google can answer with success and renew nothing, and such a sign-in does not last
      const renewed = namesSetBy(response.headers.getSetCookie()).join(", ") || "nothing";
      log.write(`google: renewing the sign-in: HTTP ${response.status}, renewed ${renewed}`);
      return response.ok;
    } catch (error) {
      log.write(`google: renewing the sign-in failed: ${errorMessage(error)}`);
      return false;
    }
  }

  async function readPageNow() {
    const isSignedIn = hasSession(cookiesOf(account.state));
    if (!isSignedIn) {
      throw noSession();
    }

    const { signal } = account;
    const url = new URL(`${APP_ORIGIN}/app`);
    const response = await readPage({
      cookie: cookieHeader(url)
    });
    // The page of an account that has left is of no use to anyone
    signal.throwIfAborted();
    absorb({
      signal,
      response,
      url
    });
    await save();
    return response;
  }

  // What one account has of Google's page, and the renewal that goes before reading it: one at a time,
  // whoever asks for the page meanwhile
  function openPage(signal: AbortSignal) {
    let renewedAt = Number.NEGATIVE_INFINITY;
    const renewal = createInFlight(async () => {
      const isOld = now() - renewedAt >= ROTATE_EVERY_MS;
      const isDue = isOld && hasSession(cookiesOf(account.state)) && !signal.aborted;
      if (!isDue) {
        return;
      }

      const isRenewed = await rotateCookies();
      // One that failed is tried again with the next page read
      if (isRenewed) {
        renewedAt = now();
      }
    });

    return requireSignedIn(
      createTokenProvider({
        async readPage() {
          await load();
          await renewal.ask();
          // Renewing takes a moment: the page is read as whoever has the account by now
          return readPageNow();
        },
        now
      })
    );
  }

  function proofLine() {
    const seconds = Math.floor(now() / MS_PER_SECOND);
    return PROOFS.flatMap(({ scheme, cookie }) => {
      const value = cookiesOf(account.state).find(({ name }) => name === cookie)?.value;
      if (value === undefined) {
        return [];
      }

      const hash = createHash("sha1").update(`${seconds} ${value} ${APP_ORIGIN}`).digest("hex");
      return [`${scheme} ${seconds}_${hash}`];
    }).join(" ");
  }

  function replace(cookies: readonly BrowserCookie[]) {
    account.send({
      kind: AccountEventKind.REPLACED,
      cookies
    });
    return save();
  }

  return {
    fetch: accountFetch,
    tokens: {
      get: () => page.get(),
      clear: () => page.clear()
    } satisfies TokenProvider,
    /** Aborted once another account, or none, has the place of this one: its answers are for nobody then. */
    get signal() {
      return account.signal;
    },
    /** The header lines that say whose request it is. */
    headerLines: () => [`Authorization:${proofLine()}`, "X-Goog-AuthUser:0"],
    /** A sign-in the window just made takes the place of the one before. */
    signIn: replace,
    signOut: () => replace([])
  };
}

export type GoogleAccountSession = ReturnType<typeof createGoogleAccount>;
