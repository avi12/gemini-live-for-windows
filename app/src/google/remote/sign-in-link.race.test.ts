import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { createGoogleAccount } from "@/google/account/google-account.ts";
import { connectSignIn, openSignInLink, serveSignIn } from "@/google/remote/sign-in-link.ts";
import { linkedTransports } from "@/lib/transport/linked-transports.ts";
import { settle } from "@/pill/testing/fake-pill.ts";
import { createGooglePort } from "@/wiring/main-thread/controller/pill-ports.ts";

const log = { write: () => undefined };
const NEXT_PERSON = {
  name: "Dana",
  pictureUri: null
};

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

// The main thread's Google port over the real account and the real link; the window is the test's
function setup() {
  const transports = linkedTransports();
  const saves: (readonly BrowserCookie[])[] = [];
  const window = serveSignIn({
    link: openSignInLink({
      transport: transports.first,
      log
    }),
    window: {
      open: () => Promise.resolve(),
      cancel: () => undefined,
      forgetBrowser: () => Promise.resolve()
    },
    log
  });
  const port = createGooglePort({
    signInWindow: connectSignIn(
      openSignInLink({
        transport: transports.second,
        log
      })
    ),
    account: createGoogleAccount({
      store: {
        load: () => Promise.resolve(sessionOf("first")),
        save(cookies) {
          saves.push(cookies);
          return Promise.resolve();
        }
      },
      log
    }),
    forgetVoices: () => Promise.resolve()
  });
  return {
    window,
    port,
    saves
  };
}

describe("the sign-in link, with both ends busy at once", () => {
  it("stays signed out when the window finished just before it heard of the sign-out", async () => {
    const { window, port, saves } = setup();
    const people: unknown[] = [];
    port.onSignedIn(person => people.push(person));
    // On its way to the main thread, which is signing out already
    window.signedIn({
      cookies: sessionOf("second"),
      account: NEXT_PERSON
    });
    await port.signOut();
    await settle();
    assert.deepEqual(saves.at(-1), []);
    assert.deepEqual(people, []);
  });

  it("signs nobody in once the sign-in was cancelled, and whoever signs in after that", async () => {
    const { window, port, saves } = setup();
    const people: unknown[] = [];
    port.onSignedIn(person => people.push(person));
    const signedIn = {
      cookies: sessionOf("second"),
      account: NEXT_PERSON
    };
    window.signedIn(signedIn);
    await port.cancelSignIn();
    await settle();
    assert.deepEqual([saves, people], [[], []]);

    window.signedIn(signedIn);
    await settle();
    assert.equal(saves.length, 1);
    assert.deepEqual(people, [NEXT_PERSON]);
  });
});
