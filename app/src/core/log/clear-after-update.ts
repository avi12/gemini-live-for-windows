import { readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

import { LOG_FILE } from "@/core/log/log.ts";

const VERSION_FILE = "log-version.txt";

function versionOfLog(file: string) {
  try {
    return readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
}

// A new version starts a new log, so a log sent after an update holds only what that version did.
// Returns whether it was cleared. A run with no installed version (not packaged) keeps its log.
export function clearLogAfterUpdate({ version, dir = appDataDir() }: { version: string | undefined; dir?: string }) {
  if (version === undefined) {
    return false;
  }

  const marker = path.join(dir, VERSION_FILE);
  if (versionOfLog(marker) === version) {
    return false;
  }

  // Never takes the app down, like the log itself
  try {
    rmSync(path.join(dir, LOG_FILE), { force: true });
    writeFileSync(marker, version);
    return true;
  } catch {
    return false;
  }
}
