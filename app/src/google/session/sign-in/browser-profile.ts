import { rm } from "node:fs/promises";
import path from "node:path";

import type { Logger } from "@/google/ports.ts";
import { errorMessage } from "@/lib/error-message.ts";

const SIGN_IN_PROFILE = "WebView2";
// Kept by versions before 0.9 for a page of Google Home; it holds the same sign-in
const OLD_HOME_PROFILE = "WebView2Home";
// The browser lets go of its files a moment after its window closes
const MAX_RETRIES = 10;
const RETRY_DELAY_MS = 300;

/** What the sign-in window's browser keeps on this PC. */
export function createBrowserProfile({ dataDir, log }: { dataDir: string; log: Logger }) {
  const directory = path.join(dataDir, SIGN_IN_PROFILE);

  async function remove(folder: string) {
    try {
      await rm(folder, {
        recursive: true,
        force: true,
        maxRetries: MAX_RETRIES,
        retryDelay: RETRY_DELAY_MS
      });
    } catch (error) {
      log.write(`google: the sign-in browser's files stay (${folder}): ${errorMessage(error)}`);
    }
  }

  return {
    directory,
    async forget() {
      await Promise.all([remove(directory), remove(path.join(dataDir, OLD_HOME_PROFILE))]);
    }
  };
}
