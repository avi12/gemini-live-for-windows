import { randomUUID } from "node:crypto";
import fileSystem from "node:fs/promises";
import path from "node:path";
import { setImmediate } from "node:timers/promises";

import { noop } from "@/lib/noop.ts";
import { createQueue } from "@/lib/state/queue.ts";

// The files something is being done to right now, each with its work in the order it was asked for
const busyFiles = new Map<string, ReturnType<typeof createQueue>>();

function inTurn({ filePath, work }: { filePath: string; work: () => Promise<void> }) {
  const file = path.resolve(filePath);
  const queue = busyFiles.get(file) ?? createQueue();
  busyFiles.set(file, queue);
  const done = queue.run(work);
  const { idle } = queue;
  void idle.then(() => {
    const isLast = queue.idle === idle;
    if (isLast) {
      busyFiles.delete(file);
    }
  });
  return done;
}

async function replaceFile({ filePath, content }: { filePath: string; content: string | Uint8Array }) {
  await fileSystem.mkdir(path.dirname(filePath), { recursive: true });
  // A name of its own, as another process may be writing the same file
  const temporary = `${filePath}.${randomUUID()}.tmp`;
  try {
    await fileSystem.writeFile(temporary, content);
    await fileSystem.rename(temporary, filePath);
  } catch (error) {
    // No later write would take its place, so it goes now
    await fileSystem.rm(temporary, { force: true }).catch(noop);
    throw error;
  }
}

/**
 * Replaces the file whole, so a reader never sees half of it. Writes of one file are done in the order
 * they were asked for, so the newest is what stays.
 */
export function writeFileAtomic({ filePath, content }: { filePath: string; content: string | Uint8Array }) {
  return inTurn({
    filePath,
    work: () =>
      replaceFile({
        filePath,
        content
      })
  });
}

/** Deletes the file, in one order with its writes: one asked for earlier does not bring it back. */
export function removeFile(filePath: string) {
  return inTurn({
    filePath,
    work: () => fileSystem.rm(filePath, { force: true })
  });
}

/** Settles once all that was asked for this file so far is done, for whoever reads it next; never rejects. */
export async function fileSettled(filePath: string) {
  await busyFiles.get(path.resolve(filePath))?.idle;
}

/** Settles once nothing is being done to any file, for whoever ends the process; never rejects. */
export async function allFilesSettled() {
  while (busyFiles.size > 0) {
    await Promise.all([...busyFiles.values()].map(({ idle }) => idle));
    // A save may be asked for by what waited for this one, which hears of it only now
    await setImmediate();
  }
}
