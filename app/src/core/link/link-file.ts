import fileSystem from "node:fs/promises";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";
import { type LinkInfo, linkInfoSchema } from "@gemini-live/protocol/link";

import { isInstanceRunning } from "@/core/instance/instance.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";

const LINK_FILE = "link.json";

function linkFilePath() {
  return path.join(appDataDir(), LINK_FILE);
}

// Where this run of the app publishes its session link for the native host to hand the extension
export function writeLinkFile({ link, filePath = linkFilePath() }: { link: LinkInfo; filePath?: string }) {
  return writeFileAtomic({
    filePath,
    content: JSON.stringify(link)
  });
}

// The running app's link; undefined when it isn't running or left no readable file
export async function readLinkFile({
  filePath = linkFilePath(),
  isRunning = isInstanceRunning
}: {
  filePath?: string;
  isRunning?: () => Promise<boolean>;
} = {}) {
  if (!(await isRunning())) {
    return undefined;
  }

  try {
    const parsed = linkInfoSchema.safeParse(JSON.parse(await fileSystem.readFile(filePath, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}
