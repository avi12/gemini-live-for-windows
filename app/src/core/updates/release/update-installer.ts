import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";

import { log } from "@/core/log/log.ts";
import { openFile } from "@/core/shell/open-external.ts";
import type { AppRelease } from "@/core/updates/app-release.ts";
import { noop } from "@/lib/noop.ts";
import { sha256OfFile } from "@/lib/sha256.ts";

import { USER_AGENT } from "./release-feed.ts";
import type { Fetch } from "./release-feed.ts";

function defaultDownloadFolder() {
  return path.join(operatingSystem.tmpdir(), "GeminiLive-update");
}

async function matches({ filePath, release }: { filePath: string; release: AppRelease }) {
  try {
    const actual = await sha256OfFile(filePath);
    return actual.toLowerCase() === release.sha256.toLowerCase();
  } catch {
    return false;
  }
}

async function fetchPackage({
  release,
  filePath,
  fetchPackage: request,
  throwIfStopped
}: {
  release: AppRelease;
  filePath: string;
  fetchPackage: Fetch;
  throwIfStopped: () => void;
}) {
  async function* untilStopped(pieces: AsyncIterable<Uint8Array>) {
    for await (const piece of pieces) {
      throwIfStopped();
      yield piece;
    }
  }

  const response = await request(release.msixUrl, {
    headers: {
      "User-Agent": USER_AGENT
    }
  });
  if (!response.ok) {
    throw new Error(`download answered ${response.status}`);
  }

  if (!response.body) {
    throw new Error("download had no body");
  }

  // Settles only once the file is closed, also when it breaks off: a stream's pipeline may still be opening
  // the file then, which comes back after whoever asked has deleted it
  await fileSystem.writeFile(filePath, untilStopped(response.body));
}

// Downloads the release into the folder, checked against its hash: the file's path, or undefined
// when it fails the hash. A copy that already matches is reused. `throwIfStopped` is asked at every
// piece that comes, and what it throws ends the download.
//
// The file is only ever whole: the release offered before may have the same path (a version published
// again), and App Installer may be told to open it while this one is still coming in.
export async function downloadRelease({
  release,
  folder = defaultDownloadFolder(),
  fetchPackage: request = fetch,
  throwIfStopped = noop
}: {
  release: AppRelease;
  folder?: string;
  fetchPackage?: Fetch;
  throwIfStopped?: () => void;
}) {
  await fileSystem.mkdir(folder, { recursive: true });
  const filePath = path.join(folder, `GeminiLive-${release.version}.msix`);
  const isCached = await matches({
    filePath,
    release
  });
  // The package is large, so a cached one is hashed once
  if (isCached) {
    return filePath;
  }

  const comingPath = `${filePath}.part`;
  try {
    await fetchPackage({
      release,
      filePath: comingPath,
      fetchPackage: request,
      throwIfStopped
    });
    const isWhole = await matches({
      filePath: comingPath,
      release
    });
    if (!isWhole) {
      log.write("update: the download didn't match its hash");
      return undefined;
    }

    await fileSystem.rename(comingPath, filePath);
    return filePath;
  } finally {
    await fileSystem.rm(comingPath, { force: true });
  }
}

// Opens the package in App Installer, where the user chooses Update. Windows checks the package's
// signature and publisher itself.
export function installRelease(filePath: string) {
  openFile({ filePath });
}
