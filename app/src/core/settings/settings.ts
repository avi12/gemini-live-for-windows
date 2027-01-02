import fileSystem from "node:fs/promises";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

import { UNNAMED_ACCOUNT } from "@/contracts/google-account.ts";
import { EngineKind } from "@/contracts/live-engine.ts";
import { log } from "@/core/log/log.ts";
import { userSecret } from "@/core/secret/user-secret.ts";
import type { UserSecret } from "@/core/secret/user-secret.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";
import { isMissingFileError } from "@/lib/error-guards.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { KeyNotSealedError } from "./key-not-sealed-error.ts";
import { defaultSettingsFile, serializeSettings, settingsFileSchema } from "./settings-file.ts";
import type { Settings } from "./settings-file.ts";

const SETTINGS_FILE = "settings.json";
const API_KEY_VARIABLE = "GEMINI_API_KEY";

interface SettingsDependencies {
  dir: string;
  env: NodeJS.ProcessEnv;
  secret: UserSecret;
  writeLog: (message: string) => void;
}

// A missing file (a first run) is told apart from one that is there but cannot be read
async function readText({ filePath, writeLog }: { filePath: string; writeLog: (message: string) => void }) {
  try {
    return {
      text: await fileSystem.readFile(filePath, "utf8"),
      isMissing: false
    };
  } catch (error) {
    const isMissing = isMissingFileError(error);
    if (!isMissing) {
      writeLog(`settings unreadable, using defaults: ${errorMessage(error)}`);
    }

    return {
      text: undefined,
      isMissing
    };
  }
}

async function loadFrom({ filePath, writeLog }: { filePath: string; writeLog: (message: string) => void }) {
  const { text, isMissing } = await readText({
    filePath,
    writeLog
  });
  const file =
    text === undefined
      ? defaultSettingsFile()
      : parseSettings({
          text,
          writeLog
        });
  return {
    ...file,
    isFirstRun: isMissing
  };
}

function parseSettings({ text, writeLog }: { text: string; writeLog: (message: string) => void }) {
  try {
    const parsed = settingsFileSchema.safeParse(JSON.parse(text));
    if (parsed.success) {
      return parsed.data;
    }

    writeLog(`settings unreadable, using defaults: ${parsed.error.message}`);
  } catch (error) {
    writeLog(`settings unreadable, using defaults: ${errorMessage(error)}`);
  }

  return defaultSettingsFile();
}

function unsealApiKey({
  protectedKey,
  secret,
  writeLog
}: {
  protectedKey: string;
  secret: UserSecret;
  writeLog: (message: string) => void;
}) {
  try {
    const plain = secret.unseal({ sealed: Buffer.from(protectedKey, "base64") });
    const key = Buffer.from(plain).toString("utf8");
    plain.fill(0);
    return key;
  } catch (error) {
    writeLog(`api key unreadable: ${errorMessage(error)}`);
    return "";
  }
}

function sealApiKey({ key, secret }: { key: string; secret: UserSecret }) {
  const plain = Buffer.from(key.trim(), "utf8");
  try {
    return Buffer.from(secret.seal({ plain })).toString("base64");
  } catch (error) {
    throw new KeyNotSealedError(error);
  } finally {
    plain.fill(0);
  }
}

export function createSettingsStore({ dir, env, secret, writeLog }: SettingsDependencies) {
  const filePath = path.join(dir, SETTINGS_FILE);

  // The settings as they are now. Saves need no order of their own: the writes of one file are queued
  function save(settings: Settings) {
    return writeFileAtomic({
      filePath,
      content: serializeSettings(settings)
    });
  }

  async function load() {
    const { settings } = await loadFrom({
      filePath,
      writeLog
    });
    return settings;
  }

  // A first run's defaults and an older version's settings are written right away, so each is dealt with
  // once. Google was the default before Live needed no account: a saved sign-in shows the person uses
  // it, and they go on signed in; without one there is nothing to go on with, and Live needs no account.
  async function loadAtStart({ hasGoogleSession }: { hasGoogleSession: () => Promise<boolean> }) {
    const { settings, isFirstRun, isFromOlderVersion } = await loadFrom({
      filePath,
      writeLog
    });
    const isGoogleCarriedOver = isFromOlderVersion && settings.engine === EngineKind.GOOGLE;
    if (isGoogleCarriedOver) {
      const isSignedIn = await hasGoogleSession();
      settings.engine = isSignedIn ? EngineKind.GOOGLE : EngineKind.ANONYMOUS;

      if (isSignedIn) {
        settings.googleAccount ??= UNNAMED_ACCOUNT;
      }

      writeLog(`settings: from an older version, Google ${isSignedIn ? "stays, signed in" : "was never signed in"}`);
    }

    if (isFirstRun || isFromOlderVersion) {
      try {
        await save(settings);
      } catch (error) {
        writeLog(`settings not written: ${errorMessage(error)}`);
      }
    }

    return {
      settings,
      isFirstRun
    };
  }

  // GEMINI_API_KEY wins, so a key can be rotated without touching the app
  function apiKey(settings: Settings) {
    const fromEnv = env[API_KEY_VARIABLE];
    if (fromEnv) {
      return fromEnv;
    }

    const protectedKey = settings.protectedApiKey;
    if (!protectedKey) {
      return "";
    }

    return unsealApiKey({
      protectedKey,
      secret,
      writeLog
    });
  }

  // In use from here on, also when it then cannot be written
  async function setApiKey({ settings, key }: { settings: Settings; key: string }) {
    settings.protectedApiKey = sealApiKey({
      key,
      secret
    });
    await save(settings);
  }

  return {
    load,
    loadAtStart,
    save,
    apiKey,
    setApiKey
  };
}

let shared: ReturnType<typeof createSettingsStore> | undefined;

function sharedStore() {
  shared ??= createSettingsStore({
    dir: appDataDir(),
    env: process.env,
    secret: userSecret,
    writeLog: message => log.write(message)
  });
  return shared;
}

export function loadSettingsAtStart(options: { hasGoogleSession: () => Promise<boolean> }) {
  return sharedStore().loadAtStart(options);
}

export function saveSettings(settings: Settings) {
  return sharedStore().save(settings);
}

export function apiKey(settings: Settings) {
  return sharedStore().apiKey(settings);
}

export function setApiKey({ settings, key }: { settings: Settings; key: string }) {
  return sharedStore().setApiKey({
    settings,
    key
  });
}
