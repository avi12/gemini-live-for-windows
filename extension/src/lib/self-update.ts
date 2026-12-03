import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

import { markSelfReload } from "@/lib/instance";

const isManifest = createGuard(
  z.looseObject({
    version: z.string(),
    version_name: z.string().optional()
  })
);

/** Which build a manifest describes: its build-stamped version_name (wxt.config.ts), else its version. */
function buildOf(manifest: { version: string; version_name?: string | undefined }) {
  return manifest.version_name ?? manifest.version;
}

/** Whether the manifest on disk names another build than the one running. */
function isOtherBuild({ onDisk, running }: { onDisk: unknown; running: string }) {
  return isManifest(onDisk) && buildOf(onDisk) !== running;
}

/**
 * Reloads when the app has put another build in the folder this extension was loaded from. An
 * unpacked extension's files are read from disk, so its manifest there says what is waiting. The
 * reload waits a turn, so a reply to the app's check goes out first; whether one is coming.
 */
export async function reloadIfUpdated() {
  const response = await fetch(browser.runtime.getURL("/manifest.json"));
  const onDisk: unknown = await response.json();
  const isOutdated = isOtherBuild({
    onDisk,
    running: buildOf(browser.runtime.getManifest())
  });
  if (isOutdated) {
    // Our own reload, not the user adding the extension again (src/lib/instance.ts)
    await markSelfReload();
    setTimeout(() => browser.runtime.reload(), 0);
  }

  return isOutdated;
}
