import fileSystem from "node:fs";
import path from "node:path";

import { refreshInstalledExtension } from "@/core/link/extension-setup.ts";
import { BridgeName, readBridgeScript } from "@/google/web-host/bridge-script.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { devBuildFolders } from "./dev-builds.ts";

// A build writes its files in a burst; act once it has been quiet this long
const SETTLE_MILLISECONDS = 200;
// wxt writes the manifest last, and stamps each build into it (version_name)
const EXTENSION_MANIFEST = "manifest.json";

const bridgeNames: ReadonlySet<string> = new Set(Object.values(BridgeName));

function isBridgeName(fileName: string): fileName is BridgeName {
  return bridgeNames.has(fileName);
}

// What the swaps act on: the Google side's live pages and its link to the extension
interface DevSwapTarget {
  swapBridge(bridge: { name: BridgeName; code: string }): Promise<void>;
  requestExtensionUpdate(): void;
}

// Calls onChange with each changed file's path relative to the folder; the returned function stops
export type WatchFolder = (watch: { folder: string; onChange: (fileName: string) => void }) => () => void;

function watchFolder({ folder, onChange }: { folder: string; onChange: (fileName: string) => void }) {
  fileSystem.mkdirSync(folder, { recursive: true });
  const watcher = fileSystem.watch(folder, { recursive: true }, (_, fileName) => {
    if (fileName !== null) {
      onChange(fileName);
    }
  });
  return () => watcher.close();
}

// Runs each key's latest action once its burst of calls has settled
function createSettler(delayMs: number) {
  const timers = new Map<string, NodeJS.Timeout>();
  return {
    settle({ key, action }: { key: string; action: () => void }) {
      clearTimeout(timers.get(key));
      timers.set(
        key,
        setTimeout(() => {
          timers.delete(key);
          action();
        }, delayMs)
      );
    },
    stop() {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
    }
  };
}

interface DevSwapOptions {
  repoRoot: string;
  target: DevSwapTarget;
  log: (message: string) => void;
  watch?: WatchFolder;
  refreshExtension?: (folders: { shippedDir: string }) => Promise<void>;
}

// While `bun run dev` runs: a rebuilt bridge is swapped into its live page (which carries its
// session on), and a rebuilt extension is copied to the folder the browser loads it from, then told
// over the link to reload into it. Nothing else reloads. The returned function stops watching.
export function swapDevBuilds({
  repoRoot,
  target,
  log,
  watch = watchFolder,
  refreshExtension = refreshInstalledExtension
}: DevSwapOptions) {
  const folders = devBuildFolders(repoRoot);
  const settler = createSettler(SETTLE_MILLISECONDS);
  // The bridge last swapped in per page, so an unchanged rewrite swaps nothing
  const swapped = new Map<BridgeName, string>();

  async function swapBridge(name: BridgeName) {
    const code = await readBridgeScript({
      name,
      directory: folders.bridgesDirectory
    });
    if (swapped.get(name) === code) {
      return;
    }

    swapped.set(name, code);
    await target.swapBridge({
      name,
      code
    });
  }

  async function updateExtension() {
    await refreshExtension({ shippedDir: folders.extensionDirectory });
    target.requestExtensionUpdate();
    log("dev: extension rebuilt; asked it to reload");
  }

  function report(error: unknown) {
    log(`dev swap: ${errorMessage(error)}`);
  }

  const stopBridges = watch({
    folder: folders.bridgesDirectory,
    onChange(fileName) {
      if (!isBridgeName(fileName)) {
        return;
      }

      settler.settle({
        key: fileName,
        action() {
          swapBridge(fileName).catch(report);
        }
      });
    }
  });
  // The build's parent: wxt empties and refills the build folder itself
  const stopExtension = watch({
    folder: path.dirname(folders.extensionDirectory),
    onChange(fileName) {
      const isBuiltManifest = fileName === path.join(path.basename(folders.extensionDirectory), EXTENSION_MANIFEST);
      if (!isBuiltManifest) {
        return;
      }

      settler.settle({
        key: EXTENSION_MANIFEST,
        action() {
          updateExtension().catch(report);
        }
      });
    }
  });

  return () => {
    stopBridges();
    stopExtension();
    settler.stop();
  };
}
