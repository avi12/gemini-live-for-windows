import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { EngineKind } from "@gemini-live/protocol/view";

import type { UserSecret } from "@/core/secret/user-secret.ts";

import { KeyNotSealedError } from "./key-not-sealed-error.ts";
import { createSettingsStore } from "./settings.ts";

// What the C# app writes: System.Text.Json, indented, PascalCase, JsonStringEnumConverter
const CSHARP_FILE = `{
  "Engine": "ApiKey",
  "Model": "gemini-3.8-live",
  "Voice": "Puck",
  "ProtectedApiKey": "c2VhbGVk",
  "MicrophoneId": null,
  "CheckForUpdates": false
}`;

const reversingSecret: UserSecret = {
  seal: ({ plain }) => Buffer.from(plain).reverse(),
  unseal: ({ sealed }) => Buffer.from(sealed).reverse()
};

describe("settings store", () => {
  let dir = "";
  let logs: string[] = [];
  beforeEach(async () => {
    dir = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "gl-settings-"));
    logs = [];
  });
  afterEach(async () => {
    await fileSystem.rm(dir, {
      recursive: true,
      force: true
    });
  });

  function store(env: NodeJS.ProcessEnv = {}) {
    return createSettingsStore({
      dir,
      env,
      secret: reversingSecret,
      writeLog: message => logs.push(message)
    });
  }

  it("gives defaults when there is no file", async () => {
    assert.deepEqual(await store().load(), {
      engine: EngineKind.ANONYMOUS,
      model: "gemini-3.8-live",
      voice: "Kore",
      publicVoice: null,
      accountVoice: null,
      protectedApiKey: null,
      microphoneId: null,
      speakerId: null,
      checkForUpdates: true,
      googleAccount: null
    });
  });

  it("counts only the launch that found no file as the first run", async () => {
    assert.equal((await startWith({ isSignedIn: false })).isFirstRun, true);
    assert.equal((await startWith({ isSignedIn: false })).isFirstRun, false);
  });

  function startWith({ isSignedIn }: { isSignedIn: boolean }) {
    return store().loadAtStart({ hasGoogleSession: () => Promise.resolve(isSignedIn) });
  }

  // What 0.8.3 writes for someone who signed in
  const signedInFile = `{"Engine":"Google","GoogleWay":"signIn","GoogleAccount":{"name":"Avi Example","pictureUri":null}}`;

  it("keeps Google, and who signed in, for someone an older version left signed in", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), signedInFile);
    const { settings } = await startWith({ isSignedIn: true });
    assert.equal(settings.engine, EngineKind.GOOGLE);
    assert.equal(settings.googleAccount?.name, "Avi Example");
  });

  it("shows a sign-in an older version never learned the name of, so it can be disconnected", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), `{"Engine":"Google"}`);
    const { settings } = await startWith({ isSignedIn: true });
    assert.equal(settings.engine, EngineKind.GOOGLE);
    assert.equal(settings.googleAccount?.name, "Google account");
  });

  it("starts with no account when an older version's Google was never signed in", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), `{"Engine":"Google"}`);
    assert.equal((await startWith({ isSignedIn: false })).settings.engine, EngineKind.ANONYMOUS);
    assert.equal((await store().load()).engine, EngineKind.ANONYMOUS);
  });

  it("carries an older version's settings over once: a later choice of Google is not looked at again", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), signedInFile);
    await startWith({ isSignedIn: true });
    assert.equal((await startWith({ isSignedIn: false })).settings.engine, EngineKind.GOOGLE);
  });

  it("leaves an older version's API key chosen, signed in with Google or not", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), CSHARP_FILE);
    assert.equal((await startWith({ isSignedIn: true })).settings.engine, EngineKind.API_KEY);
  });

  it("reads a settings.json written by the C# app, an API key staying chosen", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), CSHARP_FILE);
    assert.deepEqual(await store().load(), {
      engine: EngineKind.API_KEY,
      model: "gemini-3.8-live",
      voice: "Puck",
      publicVoice: null,
      accountVoice: null,
      protectedApiKey: "c2VhbGVk",
      microphoneId: null,
      speakerId: null,
      checkForUpdates: false,
      googleAccount: null
    });
  });

  it("reads enum names in any casing, as .NET does", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), `{"Engine":"apikey","SettingsVersion":1}`);
    assert.equal((await store().load()).engine, EngineKind.API_KEY);
  });

  it("ignores a GoogleWay an older version wrote, the extension included", async () => {
    await fileSystem.writeFile(
      path.join(dir, "settings.json"),
      `{"Engine":"Google","GoogleWay":"extension","SettingsVersion":1}`
    );
    assert.equal((await store().load()).engine, EngineKind.GOOGLE);
  });

  it("fills missing properties with defaults", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), `{"Voice":"Aoede"}`);
    const settings = await store().load();
    assert.equal(settings.voice, "Aoede");
    assert.equal(settings.checkForUpdates, true);
  });

  it("falls back to defaults and logs when the file is damaged", async () => {
    await fileSystem.writeFile(path.join(dir, "settings.json"), `{"Engine": "Nope"}`);
    assert.equal((await store().load()).engine, EngineKind.ANONYMOUS);
    await fileSystem.writeFile(path.join(dir, "settings.json"), "not json");
    assert.equal((await store().load()).engine, EngineKind.ANONYMOUS);
    assert.equal(logs.length, 2);
  });

  it("writes the same shape the C# app reads: PascalCase, two-space indent, enum names", async () => {
    const settings = await store().load();
    settings.engine = EngineKind.API_KEY;
    await store().save(settings);
    const text = await fileSystem.readFile(path.join(dir, "settings.json"), "utf8");
    assert.equal(
      text,
      [
        "{",
        '  "Engine": "ApiKey",',
        '  "Model": "gemini-3.8-live",',
        '  "Voice": "Kore",',
        '  "PublicVoice": null,',
        '  "AccountVoice": null,',
        '  "ProtectedApiKey": null,',
        '  "MicrophoneId": null,',
        '  "SpeakerId": null,',
        '  "CheckForUpdates": true,',
        '  "GoogleAccount": null,',
        '  "SettingsVersion": 1',
        "}"
      ].join("\n")
    );
    assert.deepEqual(await fileSystem.readdir(dir), ["settings.json"]);
  });

  it("writes saves made at the same time one by one, the newest last", async () => {
    const shared = store();
    const settings = await shared.load();
    const voices = ["Puck", "Aoede", "Leda"];
    await Promise.all(
      voices.map(voice => {
        settings.voice = voice;
        return shared.save({ ...settings });
      })
    );
    assert.equal((await shared.load()).voice, voices.at(-1));
    assert.deepEqual(await fileSystem.readdir(dir), ["settings.json"]);
  });

  it("saves again after a save that failed", async () => {
    const shared = store();
    const settings = await shared.load();
    // A folder where the file goes: written, it cannot take its place
    const blocker = path.join(dir, "settings.json");
    await fileSystem.mkdir(blocker);
    await assert.rejects(shared.save(settings));
    await fileSystem.rmdir(blocker);
    await shared.save(settings);
    assert.deepEqual(await fileSystem.readdir(dir), ["settings.json"]);
  });

  it("seals the key on disk and reads it back", async () => {
    const settings = await store().load();
    await store().setApiKey({
      settings,
      key: "  secret-key \n"
    });
    const onDisk = await fileSystem.readFile(path.join(dir, "settings.json"), "utf8");
    assert.ok(!onDisk.includes("secret-key"));
    assert.equal(store().apiKey(await store().load()), "secret-key");
  });

  it("lets GEMINI_API_KEY win over the sealed key", async () => {
    const settings = await store().load();
    await store().setApiKey({
      settings,
      key: "sealed"
    });
    assert.equal(store({ GEMINI_API_KEY: "from-env" }).apiKey(settings), "from-env");
    assert.equal(store({ GEMINI_API_KEY: "" }).apiKey(settings), "sealed");
  });

  it("keeps the key there was when Windows will not seal the new one, and says that this is why", async () => {
    const settings = await store().load();
    settings.protectedApiKey = "AAAA";
    const refusing = createSettingsStore({
      dir,
      env: {},
      secret: {
        seal() {
          throw new Error("CryptProtectData failed");
        },
        unseal: () => new Uint8Array()
      },
      writeLog: message => logs.push(message)
    });
    await assert.rejects(
      refusing.setApiKey({
        settings,
        key: "new"
      }),
      KeyNotSealedError
    );
    assert.equal(settings.protectedApiKey, "AAAA");
  });

  it("reads an unreadable sealed key as no key, and logs it", async () => {
    const throwing = createSettingsStore({
      dir,
      env: {},
      secret: {
        seal: () => new Uint8Array(),
        unseal() {
          throw new Error("bad data");
        }
      },
      writeLog: message => logs.push(message)
    });
    const settings = await store().load();
    settings.protectedApiKey = "AAAA";
    assert.equal(throwing.apiKey(settings), "");
    assert.equal(logs.length, 1);
  });
});
