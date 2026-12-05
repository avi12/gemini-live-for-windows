import fileSystem from "node:fs/promises";
import path from "node:path";

import { errorCode } from "@/lib/error-guards.ts";

const LOCAL_STATE_FILE = "Local State";
// What a Chromium profile needs on disk to boot with its Google session intact: its own
// preferences and its cookie store. The store is WAL-mode SQLite, so the write-ahead log and its
// shared-memory index travel with the main file, or a fresh connection can miss rows still only in
// the log (never a rollback-journal file; Chromium's Cookies database doesn't use that mode)
const PROFILE_FILES = [
  "Preferences",
  path.join("Network", "Cookies"),
  path.join("Network", "Cookies-wal"),
  path.join("Network", "Cookies-shm")
];

const COPY_ATTEMPTS = 5;
const RETRY_DELAY_MS = 200;

function sleep(delayMs: number) {
  return new Promise(resolve => setTimeout(resolve, delayMs));
}

// The browser can keep its own cookie file open with a lock plain copy would trip; CopyFile-style
// copies ordinarily still succeed against that (SQLite keeps its handle share-readable), so a
// missing file is given up on at once, but a transient lock gets a few quick retries
async function copyIfPresent({ from, to }: { from: string; to: string }) {
  for (let attempt = 1; attempt <= COPY_ATTEMPTS; attempt += 1) {
    try {
      await fileSystem.mkdir(path.dirname(to), { recursive: true });
      await fileSystem.copyFile(from, to);
      return;
    } catch (error) {
      if (errorCode(error) === "ENOENT") {
        return;
      }

      const isLast = attempt === COPY_ATTEMPTS;
      if (isLast) {
        throw error;
      }

      await sleep(RETRY_DELAY_MS);
    }
  }
}

// A throwaway copy of one profile's cookie-relevant files, under a fresh temp "User Data" root the
// real browser never touches: reading it needs no lock on the browser's own files, and a short-
// lived headless instance pointed at the copy never collides with the browser the user is using.
export async function copyProfileForReading({
  sourceDataDir,
  profileFolder,
  targetDataDir
}: {
  sourceDataDir: string;
  profileFolder: string;
  targetDataDir: string;
}) {
  await copyIfPresent({
    from: path.join(sourceDataDir, LOCAL_STATE_FILE),
    to: path.join(targetDataDir, LOCAL_STATE_FILE)
  });
  await Promise.all(
    PROFILE_FILES.map(relative =>
      copyIfPresent({
        from: path.join(sourceDataDir, profileFolder, relative),
        to: path.join(targetDataDir, profileFolder, relative)
      })
    )
  );
}
