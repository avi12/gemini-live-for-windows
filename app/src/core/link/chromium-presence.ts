import fileSystem from "node:fs";
import path from "node:path";

import { log } from "@/core/log/log.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { BROWSERS, executableOf, readBrowserCommands } from "./default-browser.ts";
import type { ReadBrowserCommands } from "./default-browser.ts";

// Where an installer puts the shortcut of a browser it installs: every user's Start menu and this one's
const START_MENU_FOLDERS = [
  path.join(process.env["PROGRAMDATA"] ?? "", "Microsoft", "Windows", "Start Menu", "Programs"),
  path.join(process.env["APPDATA"] ?? "", "Microsoft", "Windows", "Start Menu", "Programs")
];
// A burst of file events (an installer writing its shortcuts) is checked once, after it settles
const SETTLE_MILLISECONDS = 1500;

/** True when one of the Chromium browsers the extension runs in (Chrome, Edge, Brave, Opera, Vivaldi) is installed. */
async function isChromiumInstalled(readCommands: ReadBrowserCommands = readBrowserCommands) {
  const commands = await readCommands();
  return BROWSERS.some(
    browser =>
      executableOf({
        browser,
        commands
      }) !== undefined
  );
}

/**
 * Calls `listener` when a Chromium browser is installed or removed. Each install or uninstall changes the
 * Start menu, so the folders are watched (no polling) and the registry is read again only after one.
 * The returned function stops watching.
 */
export function watchChromiumPresence(listener: (isInstalled: boolean) => void) {
  const timer: { pending: NodeJS.Timeout | undefined } = { pending: undefined };
  const state: { wasInstalled: boolean | undefined } = { wasInstalled: undefined };

  async function check() {
    const isInstalled = await isChromiumInstalled();
    if (isInstalled === state.wasInstalled) {
      return;
    }

    state.wasInstalled = isInstalled;
    listener(isInstalled);
  }

  function checkNow() {
    check().catch((error: unknown) => log.write(`browser check failed: ${errorMessage(error)}`));
  }

  function checkSoon() {
    clearTimeout(timer.pending);
    timer.pending = setTimeout(checkNow, SETTLE_MILLISECONDS);
    timer.pending.unref();
  }

  const watchers = START_MENU_FOLDERS.filter(folder => fileSystem.existsSync(folder)).map(folder =>
    fileSystem.watch(folder, { recursive: true }, checkSoon)
  );
  for (const watcher of watchers) {
    watcher.unref();
  }

  // The first answer at once (always reported), later ones after each change to the Start menu
  checkNow();
  return () => {
    clearTimeout(timer.pending);
    for (const watcher of watchers) {
      watcher.close();
    }
  };
}
