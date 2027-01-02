import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { createGoogleAccount } from "@/google/account/google-account.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const PAGE_WORDS = '"GK6dn":"https://live.test","d2zJAe":"KEY","PI9WOb":"TOK"';
const SIGNED_IN_PAGE = `<html>{${PAGE_WORDS},"SNlM0e":"AT"}</html>`;
const VISITOR_PAGE = `<html>{${PAGE_WORDS}}</html>`;

function sessionOf(value: string) {
  const cookies: BrowserCookie[] = [
    {
      name: "SID",
      value,
      domain: ".google.com",
      path: "/",
      secure: true,
      httpOnly: true
    }
  ];
  return cookies;
}

// An account whose requests, and pages, are answered when the test says so
function setup() {
  const renewals: PromiseWithResolvers<Response>[] = [];
  const pages: PromiseWithResolvers<Response>[] = [];
  const account = createGoogleAccount({
    store: {
      load: () => Promise.resolve(sessionOf("first")),
      save: () => Promise.resolve()
    },
    log: {
      write: () => undefined
    },
    fetch() {
      const renewal = Promise.withResolvers<Response>();
      renewals.push(renewal);
      return renewal.promise;
    },
    readPage() {
      const page = Promise.withResolvers<Response>();
      pages.push(page);
      return page.promise;
    }
  });

  async function renewed(index: number) {
    renewals[index]?.resolve(new Response(""));
    await settle();
  }

  async function answered({ index, html }: { index: number; html: string }) {
    pages[index]?.resolve(new Response(html));
    await settle();
  }

  return {
    account,
    renewals,
    pages,
    renewed,
    answered
  };
}

describe("the Google account, with requests under way", () => {
  it("renews a sign-in once, though the page is asked for afresh while that goes on", async () => {
    const { account, renewals, renewed } = setup();
    void account.tokens.get();
    await settle();
    // A conversation whose setup failed drops the values it had, and reads the page again
    account.tokens.clear();
    void account.tokens.get();
    await settle();
    await renewed(0);
    assert.equal(renewals.length, 1);
  });

  it("keeps the new account's page when Google turns the last one away late", async () => {
    const { account, pages, renewed, answered } = setup();
    const turnedAway = assert.rejects(account.tokens.get());
    await settle();
    await renewed(0);
    await account.signIn(sessionOf("second"));
    const next = account.tokens.get();
    await settle();
    await renewed(1);
    await answered({
      index: 0,
      html: VISITOR_PAGE
    });
    await turnedAway;
    await answered({
      index: 1,
      html: SIGNED_IN_PAGE
    });
    await next;
    // The page each of the two accounts was asked for with; the next wish is met by what is known
    void account.tokens.get();
    await settle();
    assert.equal(pages.length, 2);
  });

  it("gives nobody the last account's page values, though Google answers it as before", async () => {
    const { account, renewed, answered } = setup();
    const dropped = assert.rejects(account.tokens.get());
    await settle();
    await renewed(0);
    await account.signIn(sessionOf("second"));
    await answered({
      index: 0,
      html: SIGNED_IN_PAGE
    });
    await dropped;
  });

  it("reads no page for someone who signed out while the sign-in was renewed", async () => {
    const { account, pages, renewed } = setup();
    const turnedAway = assert.rejects(account.tokens.get(), /no Google sign-in/u);
    await settle();
    await account.signOut();
    await renewed(0);
    await turnedAway;
    assert.equal(pages.length, 0);
  });

  it("tells whoever waits for an answer that the account has left, and not that it was read", async () => {
    const { account } = setup();
    const { signal } = account;
    void account.tokens.get();
    await settle();
    assert.equal(signal.aborted, false);
    await account.signOut();
    assert.equal(signal.aborted, true);
    assert.equal(account.signal.aborted, false);
  });
});
