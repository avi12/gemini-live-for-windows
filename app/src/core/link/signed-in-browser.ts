import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";

import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

import {
  AppDataRoot,
  type Browser,
  BROWSERS,
  defaultBrowser,
  executableOf,
  readBrowserCommands,
  type ReadBrowserCommands,
  type ReadProgId
} from "./default-browser.ts";

const LOCAL_STATE_FILE = "Local State";
const PREFERENCES_FILE = "Preferences";

// Local State: the profiles, and the one used last
const isLocalState = createGuard(
  z.looseObject({
    profile: z.looseObject({
      last_used: z.string().optional(),
      info_cache: z.record(z.string(), z.unknown()).optional()
    })
  })
);

// A profile's Preferences list the Google accounts signed in to it, on the web or in the browser.
// The cookie file would say the same, but a running browser keeps it locked.
const isSignedInPreferences = createGuard(
  z.looseObject({
    account_info: z.array(z.looseObject({ gaia: z.string().min(1) })).min(1)
  })
);

export type ReadText = (file: string) => Promise<string | undefined>;

export async function readTextFile(file: string) {
  try {
    return await fileSystem.readFile(file, "utf8");
  } catch {
    return undefined;
  }
}

async function readJson({ file, readText }: { file: string; readText: ReadText }) {
  const text = await readText(file);
  if (text === undefined) {
    return undefined;
  }

  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}

// A browser's profiles, the last used first
export async function profilesOf({ dataDir, readText }: { dataDir: string; readText: ReadText }) {
  const state = await readJson({
    file: path.join(dataDir, LOCAL_STATE_FILE),
    readText
  });
  if (!isLocalState(state)) {
    return [];
  }

  const { last_used: lastUsed, info_cache: cache = {} } = state.profile;
  const names = Object.keys(cache);
  return lastUsed !== undefined && names.includes(lastUsed)
    ? [lastUsed, ...names.filter(name => name !== lastUsed)]
    : names;
}

// The profile signed in to Google under one browser's own data root; shared by signedInBrowser
// (tries every installed browser) and anything that already knows which browser it wants
export async function signedInProfileOf({ dataDir, readText }: { dataDir: string; readText: ReadText }) {
  for (const profile of await profilesOf({
    dataDir,
    readText
  })) {
    const preferences = await readJson({
      file: path.join(dataDir, profile, PREFERENCES_FILE),
      readText
    });
    if (isSignedInPreferences(preferences)) {
      return profile;
    }
  }

  return undefined;
}

export interface BrowserProfile {
  browser: Browser;
  // Its executable; undefined starts it by name, for a default browser that isn't registered
  executable: string | undefined;
  // The profile signed in to Google; undefined opens the browser's last used one
  profileDirectory: string | undefined;
}

type AppDataFolders = Record<AppDataRoot, string>;

export function appDataFolders() {
  const home = operatingSystem.homedir();
  const folders: AppDataFolders = {
    [AppDataRoot.LOCAL]: process.env[AppDataRoot.LOCAL] ?? path.join(home, "AppData", "Local"),
    [AppDataRoot.ROAMING]: process.env[AppDataRoot.ROAMING] ?? path.join(home, "AppData", "Roaming")
  };
  return folders;
}

// The first installed Chromium browser with a profile signed in to Google, trying the default browser
// first, so the extension goes where the account is. With none signed in, the default browser.
export async function signedInBrowser({
  readProgId,
  readCommands = readBrowserCommands,
  readText = readTextFile,
  folders = appDataFolders()
}: {
  readProgId?: ReadProgId;
  readCommands?: ReadBrowserCommands;
  readText?: ReadText;
  folders?: AppDataFolders;
} = {}) {
  const [first, commands] = await Promise.all([defaultBrowser(readProgId), readCommands()]);
  const ordered = [first, ...BROWSERS.filter(browser => browser !== first)];
  for (const browser of ordered) {
    const executable = executableOf({
      browser,
      commands
    });
    if (executable === undefined) {
      continue;
    }

    const profileDirectory = await signedInProfileOf({
      dataDir: path.join(folders[browser.dataRoot], browser.userDataDir),
      readText
    });
    if (profileDirectory !== undefined) {
      return {
        browser,
        executable,
        profileDirectory
      } satisfies BrowserProfile;
    }
  }

  return {
    browser: first,
    executable: executableOf({
      browser: first,
      commands
    }),
    profileDirectory: undefined
  } satisfies BrowserProfile;
}
