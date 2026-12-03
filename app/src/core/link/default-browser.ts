import path from "node:path";

import { queryRegistry } from "@/lib/windows-commands.ts";

const HTTPS_CHOICE_KEY = String.raw`HKCU\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice`;
// Where every installed browser registers how to start it
const BROWSER_KEYS = [
  String.raw`HKCU\Software\Clients\StartMenuInternet`,
  String.raw`HKLM\Software\Clients\StartMenuInternet`
];

export const AppDataRoot = {
  LOCAL: "LOCALAPPDATA",
  ROAMING: "APPDATA"
} as const;
export type AppDataRoot = (typeof AppDataRoot)[keyof typeof AppDataRoot];

export interface Browser {
  name: string;
  extensionsPage: string;
  // Where its profiles live (the folder with "Local State"), under `dataRoot`
  dataRoot: AppDataRoot;
  userDataDir: string;
  // How its https ProgId starts, lower case
  progIdPrefix: string;
  // Matches its start command in the browser registry, lower case
  commandMatch: RegExp;
  // Its App Paths name, to start it by when it isn't in the browser registry
  appPathName: string;
}

// The popular Chromium browsers, in the order they are tried after the default one
export const BROWSERS: readonly Browser[] = [
  {
    name: "Chrome",
    extensionsPage: "chrome://extensions",
    dataRoot: AppDataRoot.LOCAL,
    userDataDir: path.join("Google", "Chrome", "User Data"),
    progIdPrefix: "chromehtml",
    commandMatch: /\\chrome\.exe/,
    appPathName: "chrome.exe"
  },
  {
    name: "Edge",
    extensionsPage: "edge://extensions",
    dataRoot: AppDataRoot.LOCAL,
    userDataDir: path.join("Microsoft", "Edge", "User Data"),
    progIdPrefix: "msedgehtm",
    commandMatch: /\\msedge\.exe/,
    appPathName: "msedge.exe"
  },
  {
    name: "Brave",
    extensionsPage: "brave://extensions",
    dataRoot: AppDataRoot.LOCAL,
    userDataDir: path.join("BraveSoftware", "Brave-Browser", "User Data"),
    progIdPrefix: "bravehtml",
    commandMatch: /\\brave\.exe/,
    appPathName: "brave.exe"
  },
  {
    name: "Opera",
    extensionsPage: "opera://extensions",
    dataRoot: AppDataRoot.ROAMING,
    userDataDir: path.join("Opera Software", "Opera Stable"),
    progIdPrefix: "operastable",
    commandMatch: /\\opera\\(?:launcher|opera)\.exe/,
    appPathName: "opera.exe"
  },
  {
    name: "Opera GX",
    extensionsPage: "opera://extensions",
    dataRoot: AppDataRoot.ROAMING,
    userDataDir: path.join("Opera Software", "Opera GX Stable"),
    progIdPrefix: "opera gxstable",
    commandMatch: /\\opera gx\\(?:launcher|opera)\.exe/,
    appPathName: "opera.exe"
  },
  {
    name: "Vivaldi",
    extensionsPage: "vivaldi://extensions",
    dataRoot: AppDataRoot.LOCAL,
    userDataDir: path.join("Vivaldi", "User Data"),
    progIdPrefix: "vivaldihtm",
    commandMatch: /\\vivaldi\.exe/,
    appPathName: "vivaldi.exe"
  }
];

const EDGE_INDEX = 1;

export type ReadProgId = () => Promise<string>;
// The start commands of the installed browsers
export type ReadBrowserCommands = () => Promise<readonly string[]>;

async function readProgIdWithRegExe() {
  const output = await queryRegistry([HTTPS_CHOICE_KEY, "/v", "ProgId"]);
  return /ProgId\s+REG_SZ\s+(\S+)/.exec(output)?.[1] ?? "";
}

async function readBrowserCommandsWithRegExe() {
  const outputs = await Promise.all(BROWSER_KEYS.map(key => queryRegistry([key, "/s"])));
  // Each browser's "shell\open\command" default value, e.g. "C:\...\chrome.exe"
  return outputs.flatMap(output =>
    output
      .split(/\r?\n/)
      .map(line => /^\s+\(Default\)\s+REG_SZ\s+(.+\.exe"?)\s*$/i.exec(line)?.[1])
      .filter(command => command !== undefined)
  );
}

// The executable of an installed browser, from its start command; undefined when not installed
export function executableOf({ browser, commands }: { browser: Browser; commands: readonly string[] }) {
  const command = commands.find(candidate => browser.commandMatch.test(candidate.toLowerCase()));
  return command?.replaceAll('"', "");
}

function edge() {
  const found = BROWSERS[EDGE_INDEX];
  if (!found) {
    throw new Error("Edge is missing from the browser list");
  }

  return found;
}

// The browser the user browses in; Edge, which every Windows has, when it isn't one of these
export async function defaultBrowser(readProgId: ReadProgId = readProgIdWithRegExe) {
  const progId = (await readProgId()).toLowerCase();
  return BROWSERS.find(browser => progId.startsWith(browser.progIdPrefix)) ?? edge();
}

export const readBrowserCommands: ReadBrowserCommands = readBrowserCommandsWithRegExe;
