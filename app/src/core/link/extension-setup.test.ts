import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { BrowserPageRequest } from "./browser-page.ts";
import { BROWSERS, defaultBrowser } from "./default-browser.ts";
import { connectExtension, refreshInstalledExtension } from "./extension-setup.ts";
import { signedInBrowser } from "./signed-in-browser.ts";

const CHROME_EXE = String.raw`C:\Program Files\Google\Chrome\Application\chrome.exe`;
const EDGE_EXE = String.raw`C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`;
const OPERA_GX_EXE = String.raw`C:\Users\me\AppData\Local\Programs\Opera GX\opera.exe`;
const LOCAL = String.raw`C:\Users\me\AppData\Local`;
const ROAMING = String.raw`C:\Users\me\AppData\Roaming`;

function browserNamed(name: string) {
  const found = BROWSERS.find(browser => browser.name === name);
  assert.ok(found);
  return found;
}

// Fake profile files: each browser data folder's profiles, and which are signed in to Google
interface FakeProfiles {
  lastUsed: string;
  signedIn: string[];
  all: string[];
}

function fakeProfiles(folders: Record<string, FakeProfiles>) {
  return async (file: string) => {
    for (const [dataDir, profiles] of Object.entries(folders)) {
      if (file === path.join(dataDir, "Local State")) {
        return JSON.stringify({
          profile: {
            last_used: profiles.lastUsed,
            info_cache: Object.fromEntries(profiles.all.map(name => [name, {}]))
          }
        });
      }

      for (const name of profiles.all) {
        if (file === path.join(dataDir, name, "Preferences")) {
          const accounts = profiles.signedIn.includes(name) ? [{ gaia: "123" }] : [];
          return JSON.stringify({ account_info: accounts });
        }
      }
    }

    return undefined;
  };
}

describe("default browser", () => {
  it("follows the https handler's ProgId, Edge otherwise", async () => {
    assert.equal((await defaultBrowser(async () => "ChromeHTML")).name, "Chrome");
    assert.equal((await defaultBrowser(async () => "Opera GXStable")).name, "Opera GX");
    assert.equal((await defaultBrowser(async () => "OperaStable")).name, "Opera");
    assert.equal((await defaultBrowser(async () => "VivaldiHTM.ABC")).name, "Vivaldi");
    assert.equal((await defaultBrowser(async () => "FirefoxURL-1")).name, "Edge");
  });
});

describe("signed-in browser", () => {
  const folders = {
    LOCALAPPDATA: LOCAL,
    APPDATA: ROAMING
  };
  async function commands() {
    return [`"${CHROME_EXE}"`, `"${EDGE_EXE}"`, `"${OPERA_GX_EXE}"`];
  }

  it("prefers the default browser when it is signed in, in its signed-in profile", async () => {
    const found = await signedInBrowser({
      readProgId: async () => "MSEdgeHTM",
      readCommands: commands,
      folders,
      readText: fakeProfiles({
        [path.join(LOCAL, browserNamed("Edge").userDataDir)]: {
          lastUsed: "Default",
          signedIn: ["Profile 2"],
          all: ["Default", "Profile 2"]
        },
        [path.join(LOCAL, browserNamed("Chrome").userDataDir)]: {
          lastUsed: "Default",
          signedIn: ["Default"],
          all: ["Default"]
        }
      })
    });
    assert.equal(found.browser.name, "Edge");
    assert.equal(found.executable, EDGE_EXE);
    assert.equal(found.profileDirectory, "Profile 2");
  });

  it("moves on to the next installed browser that is signed in", async () => {
    const found = await signedInBrowser({
      readProgId: async () => "MSEdgeHTM",
      readCommands: commands,
      folders,
      readText: fakeProfiles({
        [path.join(ROAMING, browserNamed("Opera GX").userDataDir)]: {
          lastUsed: "Default",
          signedIn: ["Default"],
          all: ["Default"]
        }
      })
    });
    assert.equal(found.browser.name, "Opera GX");
    assert.equal(found.executable, OPERA_GX_EXE);
  });

  it("falls back to the default browser when none is signed in", async () => {
    const found = await signedInBrowser({
      readProgId: async () => "ChromeHTML",
      readCommands: commands,
      folders,
      readText: async () => undefined
    });
    assert.equal(found.browser.name, "Chrome");
    assert.equal(found.profileDirectory, undefined);
  });
});

describe("extension setup", () => {
  let root = "";
  let shippedDir = "";
  let targetDir = "";
  beforeEach(async () => {
    root = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "gl-ext-"));
    shippedDir = path.join(root, "shipped");
    targetDir = path.join(root, "installed");
    await fileSystem.mkdir(path.join(shippedDir, "assets"), { recursive: true });
    await fileSystem.writeFile(path.join(shippedDir, "manifest.json"), '{"v":2}');
    await fileSystem.writeFile(path.join(shippedDir, "assets", "a.js"), "a");
  });
  afterEach(async () => {
    await fileSystem.rm(root, {
      recursive: true,
      force: true
    });
  });

  it("copies the files and answers the folder without opening the page when told not to", async () => {
    const opened: BrowserPageRequest[] = [];
    const folder = await connectExtension({
      shippedDir,
      targetDir,
      isPageOpened: false,
      async openPage(request) {
        opened.push(request);
      },
      async findBrowser() {
        throw new Error("no browser is looked for");
      }
    });
    assert.equal(folder, targetDir);
    assert.deepEqual(opened, []);
  });

  it("copies the files, opens the extensions page and answers the folder to drag", async () => {
    const opened: BrowserPageRequest[] = [];
    const folder = await connectExtension({
      shippedDir,
      targetDir,
      async openPage(request) {
        opened.push(request);
      },
      findBrowser: async () => ({
        browser: browserNamed("Chrome"),
        executable: CHROME_EXE,
        profileDirectory: "Profile 1"
      })
    });
    assert.equal(folder, targetDir);
    assert.equal(await fileSystem.readFile(path.join(targetDir, "assets", "a.js"), "utf8"), "a");
    assert.deepEqual(opened, [
      {
        file: CHROME_EXE,
        args: ["--profile-directory=Profile 1", "about:blank"],
        processName: "chrome",
        address: "chrome://extensions"
      }
    ]);
  });

  it("creates the folder, and brings an older one up to date", async () => {
    await refreshInstalledExtension({
      shippedDir,
      targetDir
    });
    await fileSystem.writeFile(path.join(targetDir, "manifest.json"), '{"v":1}');
    await refreshInstalledExtension({
      shippedDir,
      targetDir
    });
    assert.equal(await fileSystem.readFile(path.join(targetDir, "manifest.json"), "utf8"), '{"v":2}');
  });
});
