import fileSystem from "node:fs/promises";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

import { log } from "@/core/log/log.ts";
import { userSecret } from "@/core/secret/user-secret.ts";
import type { UserSecret } from "@/core/secret/user-secret.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";
import { isMissingFileError } from "@/lib/error-guards.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { defaultSettings, serializeSettings, settingsFileSchema } from "./settings-file.ts";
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
  return {
    settings:
      text === undefined
        ? defaultSettings()
        : parseSettings({
            text,
            writeLog
          }),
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

  return defaultSettings();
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

export function createSettingsStore({ dir, env, secret, writeLog }: SettingsDependencies) {
  const filePath = path.join(dir, SETTINGS_FILE);

  function save(settings: Settings) {
    return writeFileAtomic({
      filePath,
      content: serializeSettings(settings)
    });
  }

  // A missing file is a first run: the defaults are written right away, so only this launch counts as one
  async function load() {
    const { settings } = await loadFrom({
      filePath,
      writeLog
    });
    return settings;
  }

  // On a first run the defaults are written right away, so only this launch counts as one
  async function loadAtStart() {
    const loaded = await loadFrom({
      filePath,
      writeLog
    });
    if (!loaded.isFirstRun) {
      return loaded;
    }

    try {
      await save(loaded.settings);
    } catch (error) {
      writeLog(`settings not written: ${errorMessage(error)}`);
    }

    return loaded;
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

  async function setApiKey({ settings, key }: { settings: Settings; key: string }) {
    const plain = Buffer.from(key.trim(), "utf8");
    try {
      settings.protectedApiKey = Buffer.from(secret.seal({ plain })).toString("base64");
    } finally {
      plain.fill(0);
    }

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

export function loadSettingsAtStart() {
  return sharedStore().loadAtStart();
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
