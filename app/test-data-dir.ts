import { mkdtempSync, rmSync } from "node:fs";
import operatingSystem from "node:os";
import path from "node:path";
import { isMainThread } from "node:worker_threads";

// Each test file gets a data folder of its own (protocol/src/app-data.ts reads it from here): the tests
// neither write in the log of the app in use nor read its settings
function useOwnDataDir() {
  const dataDir = mkdtempSync(path.join(operatingSystem.tmpdir(), "gemini-live-test-"));
  process.env["LOCALAPPDATA"] = dataDir;
  process.once("exit", () =>
    rmSync(dataDir, {
      recursive: true,
      force: true
    })
  );
}

// The runner only starts the processes the files run in, and a worker has the folder of its process
const IS_TEST_FILE = isMainThread && !process.execArgv.includes("--test");
if (IS_TEST_FILE) {
  useOwnDataDir();
}
