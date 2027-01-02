import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { accountCachePathIn, readCache } from "@/anonymous/voices/cache.ts";
import { fetchAndSaveVoices } from "@/anonymous/voices/cached-voices.ts";
import { createGoogleAccount } from "@/google/account/google-account.ts";
import { fetchAccountVoices } from "@/google/voices/account-voices.ts";
import { removeFile } from "@/lib/atomic-file.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const PAGE = '<html>{"GK6dn":"https://live.test","d2zJAe":"KEY","PI9WOb":"TOK","SNlM0e":"AT"}</html>';
const LIST_CALL = "batchexecute";
const FIRST_LIST = JSON.stringify([
  ["wrb.fr", "ehqUIc", JSON.stringify([[["ursa", "en", "Ursa", "Engaged"]]]), null, null, null, "generic"]
]);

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

let dataDir = "";

describe("the account's voices, while the account changes hands", () => {
  beforeEach(async () => {
    dataDir = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "account-voices-"));
  });
  afterEach(() =>
    fileSystem.rm(dataDir, {
      recursive: true,
      force: true
    })
  );

  it("does not save the last account's list as the next one's", async () => {
    const answer = Promise.withResolvers<Response>();
    const listCalls: string[] = [];
    const account = createGoogleAccount({
      store: {
        load: () => Promise.resolve(sessionOf("first")),
        save: () => Promise.resolve()
      },
      log: {
        write: () => undefined
      },
      fetch(address) {
        if (!address.includes(LIST_CALL)) {
          return Promise.resolve(new Response(""));
        }

        listCalls.push(address);
        return answer.promise;
      },
      readPage: () => Promise.resolve(new Response(PAGE))
    });
    const filePath = accountCachePathIn(dataDir);
    // As the app loads them, in build-controller.ts
    const loading = fetchAndSaveVoices({
      filePath,
      fetchVoices: () => fetchAccountVoices(account)
    });
    await settle();
    assert.equal(listCalls.length, 1);

    // As the Google port takes over a sign-in, in pill-ports.ts
    await Promise.all([account.signIn(sessionOf("second")), removeFile(filePath)]);
    answer.resolve(new Response(FIRST_LIST));
    await loading;
    assert.equal(await readCache(filePath), undefined);
  });
});
