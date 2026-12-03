import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, describe, test } from "node:test";

import { BridgeName } from "@/google/web-host/bridge-script.ts";

import { devBuildFolders, withDevBuilds } from "./dev-builds.ts";
import { swapDevBuilds, type WatchFolder } from "./dev-swaps.ts";

const SETTLED_MS = 300;
const MANIFEST = path.join("chrome-mv3", "manifest.json");

const cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const cleanup of cleanups.splice(0)) {
    await cleanup();
  }
});

function settled() {
  return new Promise(resolve => setTimeout(resolve, SETTLED_MS));
}

// A repo whose bridge build holds both bridges, watched by hand: `change` plays a saved file
async function setup() {
  const repoRoot = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "dev-swaps-"));
  cleanups.push(() =>
    fileSystem.rm(repoRoot, {
      recursive: true,
      force: true
    })
  );
  const folders = devBuildFolders(repoRoot);
  await fileSystem.mkdir(folders.bridgesDirectory, { recursive: true });
  for (const name of Object.values(BridgeName)) {
    await fileSystem.writeFile(path.join(folders.bridgesDirectory, name), `${name}();`);
  }

  const listeners = new Map<string, (fileName: string) => void>();
  function watch({ folder, onChange }: Parameters<WatchFolder>[0]) {
    listeners.set(folder, onChange);
    return () => listeners.delete(folder);
  }
  const swaps: {
    name: BridgeName;
    code: string;
  }[] = [];
  const refreshes: string[] = [];
  const events: string[] = [];
  const stop = swapDevBuilds({
    repoRoot,
    target: {
      async swapBridge(bridge) {
        swaps.push(bridge);
      },
      requestExtensionUpdate: () => events.push("update")
    },
    log: () => undefined,
    watch,
    async refreshExtension({ shippedDir }) {
      refreshes.push(shippedDir);
      events.push("refresh");
    }
  });
  cleanups.push(stop);

  function change({ folder, fileName }: { folder: string; fileName: string }) {
    const listener = listeners.get(folder);
    assert.ok(listener, `nothing watches ${folder}`);
    listener(fileName);
  }

  return {
    folders,
    swaps,
    refreshes,
    events,
    changeBridge: (fileName: string) =>
      change({
        folder: folders.bridgesDirectory,
        fileName
      }),
    changeExtension: (fileName: string) =>
      change({
        folder: path.dirname(folders.extensionDirectory),
        fileName
      })
  };
}

describe("dev swaps", () => {
  test("a rebuilt bridge is swapped into its page once its writes settle", async () => {
    const { swaps, changeBridge } = await setup();
    changeBridge(BridgeName.GLIC);
    changeBridge(BridgeName.GLIC);
    await settled();
    assert.deepEqual(swaps, [
      {
        name: BridgeName.GLIC,
        code: `${BridgeName.GLIC}();`
      }
    ]);
  });

  test("an unchanged rewrite swaps nothing, a changed one swaps again", async () => {
    const { swaps, folders, changeBridge } = await setup();
    changeBridge(BridgeName.HOME);
    await settled();
    changeBridge(BridgeName.HOME);
    await settled();
    assert.equal(swaps.length, 1);

    await fileSystem.writeFile(path.join(folders.bridgesDirectory, BridgeName.HOME), "home2();");
    changeBridge(BridgeName.HOME);
    await settled();
    assert.deepEqual(swaps.at(-1), {
      name: BridgeName.HOME,
      code: "home2();"
    });
  });

  test("other files in the bridge build are ignored", async () => {
    const { swaps, changeBridge } = await setup();
    changeBridge("glic_bridge.js.map");
    await settled();
    assert.deepEqual(swaps, []);
  });

  test("a rebuilt extension is copied over, then asked to reload", async () => {
    const { refreshes, events, folders, changeExtension } = await setup();
    changeExtension(path.join("chrome-mv3", "background.js"));
    await settled();
    assert.deepEqual(events, []);

    changeExtension(MANIFEST);
    await settled();
    assert.deepEqual(refreshes, [folders.extensionDirectory]);
    assert.deepEqual(events, ["refresh", "update"]);
  });
});

describe("dev builds", () => {
  const files = {
    uiWorker: "C:\\app\\window.js",
    audioWorkerUrl: new URL("file:///C:/app/audio-worker.js"),
    uiaWorkerUrl: new URL("file:///C:/app/uia-worker.js"),
    screenCaptureWorkerUrl: new URL("file:///C:/app/screen-capture-worker.js"),
    cameraWorkerUrl: new URL("file:///C:/app/camera-worker.js"),
    bridgesDirectory: "C:\\app\\bridges",
    extensionDirectory: "C:\\app\\extension"
  };

  test("without `bun run dev` the shipped files are used as they are", () => {
    assert.equal(
      withDevBuilds({
        files,
        marker: undefined
      }),
      files
    );
  });

  test("with it, the bridges and the extension come from the repo's builds", () => {
    const repoRoot = "C:\\repo";
    assert.deepEqual(
      withDevBuilds({
        files,
        marker: {
          repoRoot
        }
      }),
      {
        ...files,
        bridgesDirectory: path.join(repoRoot, "bridge", "dist"),
        extensionDirectory: path.join(repoRoot, "extension", ".output", "chrome-mv3")
      }
    );
  });
});
