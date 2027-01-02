import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { CACHE_FILE, CACHE_MAX_AGE_MS, cachePathIn, isOutdated, readCache } from "@/anonymous/voices/cache.ts";
import { parsePublicVoices } from "@/anonymous/voices/parse.ts";
import { loadPublicVoices } from "@/anonymous/voices/public-voices.ts";

const MODULE_TEXT = `x=[{name:"orbit",label:"Orbit",description:"Energetic \\u00b7 Deeper voice"},
{name:"lyra",
label:"Lyra",
description:"Calm"},{name:"orbit",label:"Dup",description:"again"},{name:"",label:"Bad",description:"x"}];`;
const PAGE = '<html><script src="https://gemini.google.com/_/static/m=_b,x/d=1/rs=A?a=1&amp;b=2"></script></html>';
const ADDRESS = "https://gemini.google.com/_/static/m=hhkX1d,x/d=0/rs=A?a=1&b=2";
const START = 1_000_000;
const REDIRECT_STATUS = 302;

function page() {
  return Promise.resolve(new Response(PAGE));
}

function moduleOf(text: string) {
  return function readText() {
    return Promise.resolve(new Response(text));
  };
}

function redirect(location: string) {
  return function readRedirect() {
    return Promise.resolve(
      new Response(null, {
        status: REDIRECT_STATUS,
        headers: {
          location
        }
      })
    );
  };
}

function failing() {
  return Promise.reject(new Error("offline"));
}

let dataDir = "";

beforeEach(async () => {
  dataDir = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "voices-"));
});
afterEach(async () => {
  await fileSystem.rm(dataDir, {
    recursive: true,
    force: true
  });
});

describe("parsePublicVoices", () => {
  it("reads ids, labels and escaped descriptions across line breaks, skipping bad and duplicate ones", () => {
    assert.deepEqual(parsePublicVoices(MODULE_TEXT), [
      {
        id: "orbit",
        label: "Orbit",
        description: "Energetic \u00b7 Deeper voice"
      },
      {
        id: "lyra",
        label: "Lyra",
        description: "Calm"
      }
    ]);
  });

  it("is empty for text without voices", () => {
    assert.deepEqual(parsePublicVoices("nothing here"), []);
  });
});

describe("loadPublicVoices", () => {
  it("fetches, then saves the answer atomically (no temp file left)", async () => {
    let asked = "";
    const result = await loadPublicVoices({
      dataDir,
      readPage: page,
      readModule(url) {
        asked = url;
        return moduleOf(MODULE_TEXT)();
      }
    });
    assert.equal(asked, ADDRESS);
    assert.equal(result.voices?.length, 2);
    assert.deepEqual(await fileSystem.readdir(dataDir), [CACHE_FILE]);
  });

  it("leaves the saved list as it is when the server can't be asked", async () => {
    await loadPublicVoices({
      dataDir,
      readPage: page,
      readModule: moduleOf(MODULE_TEXT)
    });
    const saved = await readCache(cachePathIn(dataDir));
    const result = await loadPublicVoices({
      dataDir,
      readPage: redirect("https://www.google.com/sorry/index"),
      readModule: failing
    });
    assert.equal(result.failure, AnonymousFailure.ROBOT_CHECK);
    assert.equal(saved?.voices.length, 2);
    assert.deepEqual(await readCache(cachePathIn(dataDir)), saved);
  });

  it("finds a saved list outdated after a day, or when it does not say when it was fetched", async () => {
    const cache = {
      fetchedAt: START,
      voices: parsePublicVoices(MODULE_TEXT)
    };
    assert.equal(
      isOutdated({
        cache,
        now: START + CACHE_MAX_AGE_MS - 1
      }),
      false
    );
    assert.equal(
      isOutdated({
        cache,
        now: START + CACHE_MAX_AGE_MS
      }),
      true
    );
    await fileSystem.writeFile(cachePathIn(dataDir), JSON.stringify({ voices: cache.voices }));
    assert.equal((await readCache(cachePathIn(dataDir)))?.fetchedAt, 0);
  });

  it("types a first-read failure", async () => {
    const robot = await loadPublicVoices({
      dataDir,
      readPage: redirect("https://x/sorry/i"),
      readModule: failing
    });
    const offline = await loadPublicVoices({
      dataDir,
      readPage: failing,
      readModule: failing
    });
    const empty = await loadPublicVoices({
      dataDir,
      readPage: page,
      readModule: moduleOf("none")
    });
    const noScript = await loadPublicVoices({
      dataDir,
      readPage: moduleOf("<html></html>"),
      readModule: failing
    });
    const moduleRobot = await loadPublicVoices({
      dataDir,
      readPage: page,
      readModule: redirect("https://x/sorry/i")
    });
    assert.deepEqual(robot, {
      failure: AnonymousFailure.ROBOT_CHECK
    });
    assert.deepEqual(offline, {
      failure: AnonymousFailure.UNREACHABLE
    });
    assert.deepEqual(empty, {
      failure: AnonymousFailure.UNEXPECTED_RESPONSE
    });
    assert.deepEqual(noScript, {
      failure: AnonymousFailure.UNEXPECTED_RESPONSE
    });
    assert.deepEqual(moduleRobot, {
      failure: AnonymousFailure.ROBOT_CHECK
    });
    assert.deepEqual(await fileSystem.readdir(dataDir), []);
  });

  it("ignores a corrupt cache file", async () => {
    await fileSystem.writeFile(path.join(dataDir, CACHE_FILE), "{nope");
    const result = await loadPublicVoices({
      dataDir,
      readPage: failing,
      readModule: failing
    });
    assert.deepEqual(result, {
      failure: AnonymousFailure.UNREACHABLE
    });
  });
});
