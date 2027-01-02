import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";

import { createGoogleAccount } from "./google-account.ts";

const NOW_MS = 1_800_000_000_000;
const PAGE_WORDS = '"GK6dn":"https://live.test","d2zJAe":"KEY","PI9WOb":"TOK","VVlN6d":"SPEECH"';
const SIGNED_IN_PAGE = `<html>{${PAGE_WORDS},"SNlM0e":"AT","cfb2h":"BUILD","FdrFJe":"SESSION"}</html>`;
const VISITOR_PAGE = `<html>{${PAGE_WORDS}}</html>`;

function cookie({ name, value = `${name}-value`, domain = ".google.com" }: Partial<BrowserCookie> & { name: string }) {
  return {
    name,
    value,
    domain,
    path: "/",
    secure: true,
    httpOnly: true
  } satisfies BrowserCookie;
}

const SESSION = ["SID", "__Secure-1PSID", "SAPISID", "__Secure-1PAPISID", "__Secure-3PAPISID"].map(name =>
  cookie({ name })
);

function setup({
  saved = SESSION,
  page = SIGNED_IN_PAGE,
  answering = Promise.resolve()
}: {
  saved?: BrowserCookie[];
  page?: string;
  // Google answers a request once this is over
  answering?: Promise<void>;
} = {}) {
  const requests: {
    url: string;
    headers: Headers;
  }[] = [];
  const pageHeaders: Record<string, string>[] = [];
  const saves: (readonly BrowserCookie[])[] = [];
  const logs: string[] = [];
  const clock = { now: NOW_MS };
  const account = createGoogleAccount({
    store: {
      load: () => Promise.resolve(saved),
      save(cookies) {
        saves.push(cookies);
        return Promise.resolve();
      }
    },
    log: {
      write: message => logs.push(message)
    },
    async fetch(url, init) {
      requests.push({
        url,
        headers: new Headers(init?.headers)
      });
      await answering;
      return new Response("", {
        headers: {
          "set-cookie": "SIDCC=fresh; Domain=.google.com; Path=/; Secure"
        }
      });
    },
    readPage(headers) {
      pageHeaders.push(headers);
      return Promise.resolve(new Response(page));
    },
    now: () => clock.now
  });
  return {
    account,
    requests,
    pageHeaders,
    saves,
    logs,
    clock
  };
}

function settle() {
  return new Promise<void>(resolve => {
    setImmediate(resolve);
  });
}

function isSignInRequired(error: unknown) {
  return error instanceof AnonymousError && error.failure === AnonymousFailure.SIGN_IN_REQUIRED;
}

describe("the Google account", () => {
  it("reads the page with the saved sign-in, renewed first, and keeps what Google renewed", async () => {
    const { account, requests, pageHeaders, saves } = setup();
    const tokens = await account.tokens.get();
    assert.equal(tokens.requestToken, "AT");
    assert.match(requests[0]?.url ?? "", /RotateCookies/);
    assert.match(pageHeaders[0]?.["cookie"] ?? "", /SID=SID-value/);
    assert.match(pageHeaders[0]?.["cookie"] ?? "", /SIDCC=fresh/);
    assert.ok(saves.at(-1)?.some(({ name }) => name === "SIDCC"));
  });

  it("signs each request with the proofs Google's pages send, and never with the cookie itself", async () => {
    const { account } = setup();
    await account.tokens.get();
    const [authorization = "", user] = account.headerLines();
    assert.match(
      authorization,
      /^Authorization:SAPISIDHASH 1800000000_[\da-f]{40} SAPISID1PHASH 1800000000_[\da-f]{40} SAPISID3PHASH /
    );
    assert.doesNotMatch(authorization, /SAPISID-value/);
    assert.equal(user, "X-Goog-AuthUser:0");
  });

  it("says in the log which cookies were renewed, and never what they hold", async () => {
    const { account, logs } = setup();
    await account.tokens.get();
    assert.deepEqual(logs, ["google: renewing the sign-in: HTTP 200, renewed SIDCC"]);
  });

  it("asks for a sign-in when none is saved, without a request", async () => {
    const { account, requests, pageHeaders } = setup({ saved: [] });
    await assert.rejects(account.tokens.get(), isSignInRequired);
    assert.deepEqual([requests.length, pageHeaders.length], [0, 0]);
  });

  it("asks for a sign-in when Google answers as to a visitor", async () => {
    const { account } = setup({ page: VISITOR_PAGE });
    await assert.rejects(account.tokens.get(), isSignInRequired);
  });

  it("uses a new sign-in at once, and keeps none after signing out", async () => {
    const { account, saves } = setup({ saved: [] });
    await account.signIn(SESSION);
    assert.equal((await account.tokens.get()).requestToken, "AT");

    await account.signOut();
    assert.deepEqual(saves.at(-1), []);
    await assert.rejects(account.tokens.get(), isSignInRequired);
  });

  it("renews a new sign-in of its own, though the last one's renewal was still under way", async () => {
    const answer = Promise.withResolvers<void>();
    const { account, requests, saves } = setup({ answering: answer.promise });
    const last = account.tokens.get();
    await settle();
    const signingIn = account.signIn([
      cookie({
        name: "SID",
        value: "next"
      })
    ]);
    answer.resolve();
    await Promise.all([last, signingIn]);
    // What Google renewed was the last one's, and stays out of the new one
    assert.deepEqual(
      saves.at(-1)?.map(({ value }) => value),
      ["next"]
    );

    await account.tokens.get();
    const renewals = requests.filter(({ url }) => url.includes("RotateCookies"));
    assert.deepEqual(
      renewals.map(({ headers }) => headers.get("cookie")?.includes("SID=next")),
      [false, true]
    );
  });

  it("keeps a sign-in made while the saved one was still being read", async () => {
    const { account, pageHeaders } = setup();
    const reading = account.fetch("https://gemini.google.com/");
    await account.signIn([
      cookie({
        name: "SID",
        value: "next"
      })
    ]);
    await reading;
    await account.tokens.get();
    assert.match(pageHeaders[0]?.["cookie"] ?? "", /SID=next/);
  });
});
