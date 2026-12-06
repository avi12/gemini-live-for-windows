import fileSystem from "node:fs/promises";
import path from "node:path";

import { log } from "@/core/log/log.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { browserDir } from "@/lib/paths.ts";

import { type BrowserPageRequest, type OpenBrowserPage, openBrowserPage } from "./browser-page.ts";
import { type BrowserProfile, signedInBrowser } from "./signed-in-browser.ts";

const EXTENSION_FOLDER = "extension";
const BLANK_PAGE = "about:blank";

// The folder the user drags onto the extensions page; the browser keeps loading it from here
function installedExtensionDir(dir = browserDir()) {
  return path.join(dir, EXTENSION_FOLDER);
}

// Puts the extension's files somewhere a browser can load them from
async function copyShippedExtension({ shippedDir, targetDir }: { shippedDir: string; targetDir: string }) {
  await fileSystem.cp(shippedDir, targetDir, {
    recursive: true,
    force: true
  });
}

// Keeps that folder current with the build this app ships; the extension notices a new version
// there and reloads itself
export async function refreshInstalledExtension({
  shippedDir,
  targetDir = installedExtensionDir()
}: {
  shippedDir: string;
  targetDir?: string;
}) {
  try {
    await copyShippedExtension({
      shippedDir,
      targetDir
    });
  } catch (error) {
    log.write(`extension refresh failed: ${errorMessage(error)}`);
  }
}

// A new tab in the profile signed in to Google, with its extensions page typed in. Given a page and no
// --new-window, a running browser opens it as a tab of its most recently active window and brings that
// window to the front; one not running opens a window. A browser missing from the registry is started by
// name, which the App Paths key resolves the way Windows' Run box does.
function extensionsPageRequest({ browser, executable, profileDirectory }: BrowserProfile) {
  return {
    file: executable ?? browser.appPathName,
    args: [...(profileDirectory === undefined ? [] : [`--profile-directory=${profileDirectory}`]), BLANK_PAGE],
    processName: path.parse(browser.appPathName).name,
    address: browser.extensionsPage
  } satisfies BrowserPageRequest;
}

// Setup: installing the extension is the one step a browser won't let an app do for you, so open
// its extensions page; resolves to the folder to drag onto it
export async function connectExtension({
  shippedDir,
  targetDir = installedExtensionDir(),
  isPageOpened = true,
  openPage = openBrowserPage,
  findBrowser = signedInBrowser
}: {
  shippedDir: string;
  targetDir?: string;
  isPageOpened?: boolean;
  openPage?: OpenBrowserPage;
  findBrowser?: () => Promise<BrowserProfile>;
}) {
  await copyShippedExtension({
    shippedDir,
    targetDir
  });

  if (!isPageOpened) {
    return targetDir;
  }

  // The steps show meanwhile; the page takes a moment to open
  openPage(extensionsPageRequest(await findBrowser())).catch((error: unknown) => {
    log.write(`opening the extensions page failed: ${errorMessage(error)}`);
  });
  return targetDir;
}
