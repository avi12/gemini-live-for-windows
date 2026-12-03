import { type ChildProcess, spawn } from "node:child_process";
import fileSystem from "node:fs";
import path from "node:path";

// The builds `bun run dev` keeps current for the installed app, which swaps each one in live
// (app/src/wiring/dev/dev-swaps.ts): the page bridges, rebuilt by esbuild's own watcher, and the
// browser extension, rebuilt with `wxt build` whenever one of its source files is saved
const BRIDGE_BUILD_SCRIPT = path.join("bridge", "build.mjs");
const EXTENSION_FOLDER = "extension";
const EXTENSION_SOURCES = path.join(EXTENSION_FOLDER, "src");
// Saving several files at once makes one build
const SETTLE_MILLISECONDS = 300;

function report(message: string) {
  process.stderr.write(`dev: ${message}\n`);
}

// Rebuilds the extension, one build at a time: a save during a build makes one more after it
function createExtensionBuilder(repoRoot: string) {
  const state: {
    running: ChildProcess | undefined;
    isPending: boolean;
  } = {
    running: undefined,
    isPending: false
  };

  function build() {
    if (state.running) {
      state.isPending = true;
      return;
    }

    const child = spawn("bun", ["run", "build"], {
      cwd: path.join(repoRoot, EXTENSION_FOLDER),
      stdio: "ignore"
    });
    state.running = child;
    child.on("error", error => report(`extension build failed to start: ${error.message}`));
    child.on("exit", code => {
      state.running = undefined;
      report(code === 0 ? "extension rebuilt" : `extension build failed (exit ${String(code)})`);

      if (state.isPending) {
        state.isPending = false;
        build();
      }
    });
  }

  return {
    build,
    stop: () => state.running?.kill()
  };
}

// Starts both builds; the returned function stops them (only the processes started here)
export function startDevBuilds(repoRoot: string) {
  const bridges = spawn(process.execPath, [path.join(repoRoot, BRIDGE_BUILD_SCRIPT), "--watch"], {
    cwd: repoRoot,
    stdio: ["ignore", "ignore", "inherit"]
  });
  bridges.on("error", error => report(`bridge watcher failed to start: ${error.message}`));

  const extension = createExtensionBuilder(repoRoot);
  extension.build();
  const pending: { timer: NodeJS.Timeout | undefined } = { timer: undefined };
  const watcher = fileSystem.watch(path.join(repoRoot, EXTENSION_SOURCES), { recursive: true }, () => {
    clearTimeout(pending.timer);
    pending.timer = setTimeout(extension.build, SETTLE_MILLISECONDS);
  });

  return () => {
    clearTimeout(pending.timer);
    watcher.close();
    bridges.kill();
    extension.stop();
  };
}
