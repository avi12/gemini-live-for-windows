import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { accountCachePathIn, readCache, writeCache } from "@/anonymous/voices/cache.ts";
import { connectSignIn, openSignInLink, serveSignIn } from "@/google/remote/sign-in-link.ts";
import { noop } from "@/lib/noop.ts";
import { linkedTransports } from "@/lib/transport/linked-transports.ts";
import type { VoicesPort } from "@/pill/ports.ts";
import { createGooglePort } from "@/wiring/main-thread/controller/pill-ports.ts";
import {
  createPublicVoicesPort,
  DEFAULT_VOICE,
  forgetAccountVoices
} from "@/wiring/main-thread/controller/public-voices-port.ts";

const BEFORE = {
  id: "before",
  label: "Before",
  description: ""
};
const AFTER = {
  id: "after",
  label: "After",
  description: ""
};

let dataDir = "";
beforeEach(async () => {
  dataDir = await fileSystem.mkdtemp(path.join(tmpdir(), "account-voices-"));
});
afterEach(async () => {
  await fileSystem.rm(dataDir, {
    recursive: true,
    force: true
  });
});

function saveVoicesOfBefore() {
  return writeCache({
    filePath: accountCachePathIn(dataDir),
    cache: {
      fetchedAt: Date.now(),
      voices: [BEFORE]
    }
  });
}

// The Google port over the real link, whose window is the test's, and the voice card of whoever signs in
function setup() {
  const log = { write: noop };
  const transports = linkedTransports();
  const window = serveSignIn({
    link: openSignInLink({
      transport: transports.first,
      log
    }),
    window: {
      open: () => Promise.resolve(),
      cancel: noop,
      forgetBrowser: () => Promise.resolve()
    },
    log
  });
  const google = createGooglePort({
    signInWindow: connectSignIn(
      openSignInLink({
        transport: transports.second,
        log
      })
    ),
    account: {
      signIn: () => Promise.resolve(),
      signOut: () => Promise.resolve(),
      tokens: {
        get: () => Promise.reject(new Error("not asked for")),
        clear: noop
      }
    },
    forgetVoices: () =>
      forgetAccountVoices({
        dataDir,
        log: noop
      })
  });
  const { port: voices } = createPublicVoicesPort({
    dataDir,
    chosen: () => null,
    choose: () => Promise.resolve(),
    account: {
      isInUse: () => true,
      setAside: () => null,
      load: () => Promise.resolve({ voices: [AFTER] })
    },
    log: noop,
    load: () => Promise.resolve({ failure: AnonymousFailure.UNREACHABLE }),
    isPaused: () => false
  });
  return {
    window,
    google,
    voices
  };
}

describe("the voice card that waited for somebody else to sign in", () => {
  it("lists that person's voices, not those saved for the account before", async () => {
    await saveVoicesOfBefore();
    const { window, google, voices } = setup();
    const listed = Promise.withResolvers<Awaited<ReturnType<VoicesPort["list"]>>>();
    google.onSignedIn(() => listed.resolve(voices.list({ isOnAccount: true })));
    window.signedIn({
      cookies: [],
      account: null
    });
    const { choices } = await listed.promise;
    assert.deepEqual(
      choices.voices.map(({ name }) => name),
      [DEFAULT_VOICE.name, AFTER.label]
    );
  });
});

describe("the voices saved for an account", () => {
  it("are gone once it left, also when they were just being saved", async () => {
    const saving = saveVoicesOfBefore();
    await forgetAccountVoices({
      dataDir,
      log: noop
    });
    await saving;
    assert.equal(await readCache(accountCachePathIn(dataDir)), undefined);
  });

  it("are told of in the log when they cannot be deleted", async context => {
    const logs: string[] = [];
    const { mock: refusal } = context.mock.method(fileSystem, "rm", () =>
      Promise.reject(new Error("EPERM: operation not permitted, unlink"))
    );
    await forgetAccountVoices({
      dataDir,
      log: message => logs.push(message)
    });
    refusal.restore();
    assert.match(logs.join("\n"), /voices failed: EPERM/u);
  });
});
