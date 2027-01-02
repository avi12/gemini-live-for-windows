import { allFilesSettled } from "@/lib/atomic-file.ts";
import { delay } from "@/lib/delay.ts";

// A save takes milliseconds; a disk that hangs does not keep an app that was told to go
const MOST_MS = 2000;

/**
 * What is being saved gets done, for whoever is about to end the process: ended in the middle of it, the
 * choice is lost and half a file stays behind. Never rejects.
 */
export async function untilSaved() {
  await Promise.race([allFilesSettled(), delay(MOST_MS)]);
}
