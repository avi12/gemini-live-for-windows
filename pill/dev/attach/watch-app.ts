import path from "node:path";

import { removePillDevMarker, writePillDevMarker } from "@gemini-live/protocol/pill-dev";

import { PILL_ROOT } from "#dev/window/module-server.ts";

import { startDevBuilds } from "./dev-builds.ts";

const ATTACH_MODULE = path.join(import.meta.dirname, "attach.ts");
const STOP_SIGNALS = ["SIGINT", "SIGTERM", "SIGBREAK"] as const;
const KEEP_ALIVE_MILLISECONDS = 60_000;

function report(message: string) {
  process.stderr.write(`dev: ${message}\n`);
}

// While this runs, the installed app starts its pill from this repo's module server: the marker
// is what it looks for, and it is gone again the moment this ends
export function runWatchApp() {
  const repoRoot = path.resolve(PILL_ROOT, "..");
  writePillDevMarker({
    marker: {
      pillDevEntry: ATTACH_MODULE,
      repoRoot,
      pid: process.pid
    }
  });
  const stopBuilds = startDevBuilds(repoRoot);
  process.on("exit", () => {
    stopBuilds();
    removePillDevMarker();
  });
  for (const signal of STOP_SIGNALS) {
    process.on(signal, () => process.exit(0));
  }

  report(`the installed app now loads the pill from ${path.join(PILL_ROOT, "src")}; press Win+C to open it`);
  report("saved bridges swap into their live pages, and a saved extension reloads itself");
  return new Promise<number>(() => setInterval(() => undefined, KEEP_ALIVE_MILLISECONDS));
}
