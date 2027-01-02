import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { isGoogleCookie } from "@gemini-live/protocol/google-session";
import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import { CookieSameSite } from "winui-svelte/messaging/web-view2";

import { googleAuthCookies } from "@/google/session/cookies.ts";

import { createGoogleSignIn, isSignInCompleteUri, signInCompleteUriSchema } from "./google-sign-in.ts";
import type { SignInHost } from "./sign-in-host.ts";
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

const BUTTON = JSON.stringify({
  label: "Google Account: Avi Example (avi@example.com)",
  picture: null
});

// The window as the sign-in drives it: `land` is Google sending the person back to Gemini
function createFakeHost({
  startBrowser = () => Promise.resolve(),
  readButton = () => Promise.resolve(BUTTON)
}: {
  startBrowser?: (() => Promise<void>) | undefined;
  readButton?: (() => Promise<string>) | undefined;
}) {
  const calls: string[] = [];
  const closeListeners: (() => void)[] = [];
  const pageListeners: (() => void)[] = [];
  let source = "about:blank";

  function close() {
    calls.push("close");
    for (const listener of closeListeners.splice(0)) {
      listener();
    }
  }

  const host: SignInHost = {
    bringToFront: () => calls.push("front"),
    close,
    onClosed: listener => closeListeners.push(listener),
    async startBrowser() {
      await startBrowser();
      return {
        get source() {
          return source;
        },
        navigate(url) {
          source = url;
        },
        executeScriptAsync: readButton,
        onNavigationCompleted: listener => pageListeners.push(listener)
      };
    },
    readCookies: () => Promise.resolve([cookie()])
  };
  return {
    host,
    calls,
    async land() {
      source = "https://gemini.google.com/app";
      for (const listener of pageListeners) {
        listener();
      }
      await settle();
    }
  };
}

function settle() {
  return new Promise<void>(resolve => {
    setImmediate(resolve);
  });
}

function setup(options: Parameters<typeof createFakeHost>[0] = {}) {
  const hosts: ReturnType<typeof createFakeHost>[] = [];
  const signedIn: unknown[] = [];
  const closed: string[] = [];
  const signIn = createGoogleSignIn({
    profileDir: "profile",
    isDebugging: false,
    log: {
      write: () => undefined
    },
    onSignedIn: (cookies, account) =>
      signedIn.push({
        names: cookies.map(({ name }) => name),
        account
      }),
    onClosed: () => closed.push("closed"),
    async loadHost() {
      await settle();
      return () => {
        const fake = createFakeHost(options);
        hosts.push(fake);
        return fake.host;
      };
    }
  });
  return {
    signIn,
    hosts,
    signedIn,
    closed
  };
}

describe("the sign-in window", () => {
  test("hands on who signed in, and closes", async () => {
    const { signIn, hosts, signedIn } = setup();
    await signIn.open();
    await hosts[0]?.land();
    assert.deepEqual(signedIn, [
      {
        names: ["SID"],
        account: {
          name: "Avi Example",
          pictureUri: null
        }
      }
    ]);
    assert.deepEqual(hosts[0]?.calls, ["front", "close"]);
    assert.equal(signIn.isOpen, false);
  });

  test("opens one window however fast it is asked for again, and then brings it forward", async () => {
    const { signIn, hosts } = setup();
    await Promise.all([signIn.open(), signIn.open()]);
    assert.equal(hosts.length, 1);
    await signIn.open();
    assert.equal(hosts.length, 1);
    assert.deepEqual(hosts[0]?.calls, ["front", "front"]);
  });

  test("opens none when it is cancelled before its window is there", async () => {
    const { signIn, hosts } = setup();
    const opening = signIn.open();
    signIn.cancel();
    await opening;
    assert.equal(hosts.length, 0);
    assert.equal(signIn.isOpen, false);
  });

  test("hands on a sign-in at once when the person closes the window before they are named", async () => {
    const { signIn, hosts, signedIn } = setup({ readButton: () => new Promise(() => undefined) });
    await signIn.open();
    await hosts[0]?.land();
    assert.deepEqual(signedIn, []);
    hosts[0]?.host.close();
    assert.deepEqual(signedIn, [
      {
        names: ["SID"],
        account: null
      }
    ]);
    assert.equal(signIn.isOpen, false);
  });

  test("says that the person closed it before they signed in, and not after", async () => {
    const { signIn, hosts, signedIn, closed } = setup();
    await signIn.open();
    hosts[0]?.host.close();
    assert.deepEqual(closed, ["closed"]);
    assert.deepEqual(signedIn, []);

    await signIn.open();
    await hosts[1]?.land();
    assert.equal(signedIn.length, 1);
    assert.deepEqual(closed, ["closed"]);
  });

  test("hands on nothing once cancelled, however late Google answers", async () => {
    const button = Promise.withResolvers<string>();
    const { signIn, hosts, signedIn } = setup({ readButton: () => button.promise });
    await signIn.open();
    await hosts[0]?.land();
    signIn.cancel();
    button.resolve(BUTTON);
    await settle();
    assert.deepEqual(signedIn, []);
    assert.ok(hosts[0]?.calls.includes("close"));
  });

  test("says that its browser would not start, and can be asked for again", async () => {
    const { signIn, hosts } = setup({ startBrowser: () => Promise.reject(new Error("no runtime")) });
    await assert.rejects(signIn.open(), /no runtime/);
    assert.equal(signIn.isOpen, false);
    await assert.rejects(signIn.open(), /no runtime/);
    assert.equal(hosts.length, 2);
  });

  test("keeps a failure to itself when nobody waits for the window any more", async () => {
    const browser = Promise.withResolvers<void>();
    const { signIn } = setup({ startBrowser: () => browser.promise });
    const opening = signIn.open();
    await settle();
    signIn.cancel();
    browser.reject(new Error("closed"));
    await opening;
    assert.equal(signIn.isOpen, false);
  });
});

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
