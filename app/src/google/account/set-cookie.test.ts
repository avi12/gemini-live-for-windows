import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { isSentTo, withSetCookies } from "./set-cookie.ts";

const NOW_MS = 1_800_000_000_000;
const NOW_SECONDS = 1_800_000_000;
const HOUR_SECONDS = 3600;
const GEMINI = new URL("https://gemini.google.com/app");

const SID: BrowserCookie = {
  name: "SID",
  value: "old",
  domain: ".google.com",
  path: "/",
  secure: true,
  httpOnly: true
};

function isSent(changes: Partial<BrowserCookie>) {
  return isSentTo({
    cookie: {
      ...SID,
      ...changes
    },
    url: GEMINI,
    nowMs: NOW_MS
  });
}

function afterLines(...lines: string[]) {
  return withSetCookies({
    cookies: [SID],
    lines,
    host: "gemini.google.com",
    nowMs: NOW_MS
  });
}

describe("isSentTo", () => {
  it("sends a domain's cookie to its subdomains and a host's cookie to that host only", () => {
    assert.equal(isSent({}), true);
    assert.equal(isSent({ domain: "gemini.google.com" }), true);
    assert.equal(isSent({ domain: "accounts.google.com" }), false);
    assert.equal(isSent({ domain: ".notgoogle.com" }), false);
  });

  it("leaves out other paths and expired cookies", () => {
    assert.equal(isSent({ path: "/other" }), false);
    assert.equal(isSent({ expirationDate: NOW_SECONDS - 1 }), false);
    assert.equal(isSent({ expirationDate: NOW_SECONDS + 1 }), true);
  });
});

describe("withSetCookies", () => {
  it("replaces a cookie in place, with its expiry", () => {
    const [cookie, ...others] = afterLines(`SID=new=1; Domain=google.com; Path=/; Secure; Max-Age=${HOUR_SECONDS}`);
    assert.equal(cookie?.value, "new=1");
    assert.equal(cookie.expirationDate, NOW_SECONDS + HOUR_SECONDS);
    assert.deepEqual(others, []);
  });

  it("takes no cookie that is not part of the sign-in", () => {
    assert.deepEqual(afterLines("_ga=tracking; Domain=.google.com; Path=/"), [SID]);
  });
});
