import path from "node:path";

import {
  type Browser,
  BROWSERS,
  defaultBrowser,
  executableOf,
  readBrowserCommands,
  type ReadBrowserCommands,
  type ReadProgId
} from "@/core/link/default-browser.ts";
import {
  appDataFolders,
  profilesOf,
  type ReadText,
  readTextFile,
  signedInProfileOf
} from "@/core/link/signed-in-browser.ts";

// The setting's one other value, meaning "whichever browser Windows opens links in"; never one of
// BROWSERS' own names, so the two spaces can't collide
export const SYSTEM_DEFAULT_BROWSER = "system-default";

// The closed set a browser-choice setting may hold: the sentinel, or one of BROWSERS' own names.
// Derived from BROWSERS so the two lists can't drift apart.
export const COOKIE_BROWSER_CHOICES = [SYSTEM_DEFAULT_BROWSER, ...BROWSERS.map(browser => browser.name)] as const;
export type CookieBrowserChoice = (typeof COOKIE_BROWSER_CHOICES)[number];

export interface ChosenBrowserProfile {
  browser: Browser;
  executable: string;
  // Every profile folder this browser has, ordered best guess first: the one whose Preferences
  // show a signed-in Google account (usually right), then every other profile, last-used first.
  // Chrome-sync "signed in" and "has a live google.com cookie" are different facts, so the actual
  // read tries each in order and keeps the first with a real session, rather than trusting this
  // order alone.
  profileCandidates: readonly string[];
}

// What the setting named, resolved to an installed browser and the profile signed in to Google;
// undefined when that browser (or any, for the system-default choice) isn't installed
export async function resolveCookieBrowser({
  choice,
  readProgId,
  readCommands = readBrowserCommands,
  readText = readTextFile
}: {
  choice: CookieBrowserChoice;
  readProgId?: ReadProgId;
  readCommands?: ReadBrowserCommands;
  readText?: ReadText;
}) {
  const commands = await readCommands();
  const named =
    choice === SYSTEM_DEFAULT_BROWSER
      ? await defaultBrowser(readProgId)
      : BROWSERS.find(browser => browser.name === choice);
  if (!named) {
    return undefined;
  }

  const executable = executableOf({
    browser: named,
    commands
  });
  if (executable === undefined) {
    return undefined;
  }

  const folders = appDataFolders();
  const dataDir = path.join(folders[named.dataRoot], named.userDataDir);
  const [signedIn, all] = await Promise.all([
    signedInProfileOf({
      dataDir,
      readText
    }),
    profilesOf({
      dataDir,
      readText
    })
  ]);
  const profileCandidates = signedIn === undefined ? all : [signedIn, ...all.filter(profile => profile !== signedIn)];
  return {
    browser: named,
    executable,
    profileCandidates
  };
}
