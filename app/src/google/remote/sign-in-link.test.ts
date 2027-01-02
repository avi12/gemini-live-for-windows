import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { linkedTransports } from "@/lib/transport/linked-transports.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

import type { SignedIn } from "./protocol.ts";
import { connectSignIn, openSignInLink, serveSignIn } from "./sign-in-link.ts";

const ACCOUNT = {
  name: "Dana",
  pictureUri: null
};

// A window that notes what is asked of it, under the name of the code that made it
function windowOf({ calls, name = "" }: { calls: string[]; name?: string }) {
  return {
    open() {
      calls.push(`${name}open`);
      return Promise.resolve();
    },
    cancel: () => calls.push(`${name}cancel`),
    forgetBrowser() {
      calls.push(`${name}forget`);
      return Promise.resolve();
    }
  };
}

function setup() {
  const transports = linkedTransports();
  const calls: string[] = [];
  const log = { write: () => undefined };
  const links = {
    ui: openSignInLink({
      transport: transports.first,
      log
    }),
    main: openSignInLink({
      transport: transports.second,
      log
    })
  };
  const server = serveSignIn({
    link: links.ui,
    window: windowOf({ calls }),
    log
  });
  return {
    links,
    log,
    server,
    client: connectSignIn(links.main),
    calls
  };
}

describe("the sign-in link", () => {
  it("opens and closes the window, and forgets its browser, when asked", async () => {
    const { client, calls } = setup();
    await client.open();
    await client.cancel();
    await client.forgetBrowser();
    assert.deepEqual(calls, ["open", "cancel", "forget"]);
  });

  it("goes on over the same link with both ends made again, as a dev hot swap does", async () => {
    const { links, log, client, calls } = setup();
    const received: string[] = [];
    const stop = client.onSignedIn(() => received.push("old"));

    const server = serveSignIn({
      link: links.ui,
      window: windowOf({
        calls,
        name: "new "
      }),
      log
    });
    stop();
    const next = connectSignIn(links.main);
    next.onSignedIn(() => received.push("new"));

    await next.open();
    server.signedIn({
      cookies: [],
      account: ACCOUNT
    });
    await settle();
    assert.deepEqual(calls, ["new open"]);
    assert.deepEqual(received, ["new"]);
  });

  it("says that the window closed, unless nobody waits for it any more", async () => {
    const { server, client } = setup();
    const heard: string[] = [];
    client.onClosed(() => heard.push("closed"));
    server.closed();
    await settle();
    assert.deepEqual(heard, ["closed"]);

    const cancelling = client.cancel();
    server.closed();
    await cancelling;
    await settle();
    assert.deepEqual(heard, ["closed"]);
  });

  it("hands over who signed in with the cookies it left", async () => {
    const { server, client } = setup();
    const received: SignedIn[] = [];
    client.onSignedIn(signIn => received.push(signIn));
    server.signedIn({
      cookies: [
        {
          name: "SID",
          value: "v",
          domain: ".google.com",
          path: "/",
          secure: true,
          httpOnly: true
        }
      ],
      account: ACCOUNT
    });
    await settle();
    assert.equal(received[0]?.cookies[0]?.name, "SID");
    assert.equal(received[0].cookies[0].expirationDate, null);
    assert.deepEqual(received[0].account, ACCOUNT);
  });
});
