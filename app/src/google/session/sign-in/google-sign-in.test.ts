import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isGoogleCookie } from "@gemini-live/protocol/google-session";
import type { BrowserCookie } from "@gemini-live/protocol/link";
import { CookieSameSite } from "winui-svelte/messaging/web-view2";

import { googleAuthCookies } from "@/google/session/cookies.ts";
import type { SessionSource } from "@/google/session/link/session-link.ts";
import { createSessionHub } from "@/google/session/session-hub.ts";

import { isSignInCompleteUri, signInCompleteUriSchema } from "./google-sign-in.ts";
import { parseWebViewCookies } from "./web-view-cookies.ts";

// A raw WebView2 cookie; overrides may be deliberately malformed
function webViewCookie(overrides: Record<string, unknown> = {}) {
  return {
    name: "SID",
    value: "v",
    domain: ".google.com",
    path: "/",
    isSecure: true,
    isHttpOnly: true,
    sameSite: CookieSameSite.LAX,
    ...overrides
  };
}

function cookie(overrides: Partial<BrowserCookie> = {}) {
  const result: BrowserCookie = {
    name: "SID",
    value: "v",
    domain: ".google.com",
    path: "/",
    secure: true,
    httpOnly: true,
    sameSite: "lax",
    expirationDate: null,
    ...overrides
  };
  return result;
}

describe("isSignInCompleteUri", () => {
  test("accepts https URLs on gemini.google.com only", () => {
    assert.equal(isSignInCompleteUri("https://gemini.google.com/glic"), true);
    assert.equal(isSignInCompleteUri("https://gemini.google.com/app"), true);
    assert.equal(isSignInCompleteUri("https://accounts.google.com/v3/signin/identifier"), false);
    assert.equal(isSignInCompleteUri("http://gemini.google.com/glic"), false);
    assert.equal(isSignInCompleteUri("https://notgemini.google.com/glic"), false);
    assert.equal(isSignInCompleteUri("about:blank"), false);
    assert.equal(isSignInCompleteUri("not a url"), false);
  });
});

describe("Google cookie filtering and conversion", () => {
  test("matches google.com and subdomains, never lookalikes", () => {
    assert.equal(isGoogleCookie({ domain: "google.com" }), true);
    assert.equal(isGoogleCookie({ domain: ".google.com" }), true);
    assert.equal(isGoogleCookie({ domain: "accounts.google.com" }), true);
    assert.equal(isGoogleCookie({ domain: "notgoogle.com" }), false);
    assert.equal(isGoogleCookie({ domain: "google.com.evil.example" }), false);
  });

  test("keeps only unique Google auth cookies", () => {
    const result = googleAuthCookies([
      cookie({
        name: "SID",
        value: "first"
      }),
      cookie({
        name: "SID",
        value: "latest"
      }),
      cookie({
        name: "__Secure-1PSID",
        domain: "github.com"
      }),
      cookie({ name: "_ga" })
    ]);
    assert.deepEqual(
      result.map(item => `${item.name}=${item.value}`),
      ["SID=latest"]
    );
  });

  test("maps WebView2 SameSite values to the WebExtension spelling", () => {
    const { cookies } = parseWebViewCookies([
      webViewCookie({
        name: "__Secure-1PSID",
        sameSite: CookieSameSite.NONE,
        expires: 1_700_000_000
      }),
      webViewCookie({
        sameSite: CookieSameSite.STRICT,
        isSecure: false
      }),
      webViewCookie({ sameSite: CookieSameSite.LAX })
    ]);
    assert.deepEqual(
      cookies.map(item => item.sameSite),
      ["no_restriction", "strict", "lax"]
    );
    assert.equal(cookies[0]?.expirationDate, 1_700_000_000);
    assert.equal(cookies[1]?.expirationDate, null);
  });

  test("drops malformed cookies and counts them instead of throwing", () => {
    const result = parseWebViewCookies([
      webViewCookie(),
      webViewCookie({ sameSite: "bogus" }),
      webViewCookie({ name: "" }),
      webViewCookie({ isSecure: "yes" }),
      null,
      "cookie"
    ]);
    assert.equal(result.cookies.length, 1);
    assert.equal(result.droppedCount, 5);
  });

  test("brands only Gemini https addresses as sign-in completion", () => {
    assert.equal(signInCompleteUriSchema.safeParse("https://gemini.google.com/glic").success, true);
    assert.equal(signInCompleteUriSchema.safeParse("http://gemini.google.com/glic").success, false);
  });
});

describe("createSessionHub", () => {
  test("delivers local WebView2 sign-in cookies alongside the extension link", () => {
    const extensionCookies: ((cookies: readonly BrowserCookie[]) => void)[] = [];
    const link: SessionSource = {
      isExtensionConnected: false,
      isInSeveralBrowsers: false,
      onSeveralBrowsers: () => () => undefined,
      onCookies(listener) {
        extensionCookies.push(listener);
        return () => undefined;
      },
      onConnected: () => () => undefined,
      requestCookies: () => undefined,
      requestRefresh: () => undefined
    };

    const hub = createSessionHub(link);
    const received: string[][] = [];
    let connectedCount = 0;
    hub.source.onCookies(list => received.push(list.map(item => item.name)));
    hub.source.onConnected(() => {
      connectedCount += 1;
    });

    hub.adoptLocalSession([cookie({ name: "SID" })]);
    for (const listener of extensionCookies) {
      listener([cookie({ name: "__Secure-1PSID" })]);
    }

    assert.equal(connectedCount, 1);
    assert.deepEqual(received, [["SID"], ["__Secure-1PSID"]]);
  });
});
