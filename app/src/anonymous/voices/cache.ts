import fileSystem from "node:fs/promises";
import path from "node:path";

import { z } from "zod";

import { publicVoiceSchema } from "@/anonymous/voices/parse.ts";
import type { PublicVoice } from "@/anonymous/voices/parse.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";

export const CACHE_FILE = "public-voices.json";
const ACCOUNT_CACHE_FILE = "account-voices.json";
/** How long a saved list is shown before the server is asked again. */
export const CACHE_MAX_AGE_MS = 24 * 60 * 60 * 1000;

const cacheSchema = z.object({
  // A list saved without its time is as old as can be
  fetchedAt: z.number().default(0),
  voices: z.array(publicVoiceSchema).min(1)
});

export interface VoiceCache {
  fetchedAt: number;
  voices: PublicVoice[];
}

export function cachePathIn(dataDir: string) {
  return path.join(dataDir, CACHE_FILE);
}

export function accountCachePathIn(dataDir: string) {
  return path.join(dataDir, ACCOUNT_CACHE_FILE);
}

/** The saved list, or undefined when there is none or it is not ours. */
export async function readCache(filePath: string) {
  try {
    const parsed = cacheSchema.safeParse(JSON.parse(await fileSystem.readFile(filePath, "utf8")));
    return parsed.success ? parsed.data : undefined;
  } catch {
    return undefined;
  }
}

/** Whether the server is to be asked again; a clock set back counts as old too. */
export function isOutdated({ cache, now }: { cache: VoiceCache; now: number }) {
  const age = now - cache.fetchedAt;
  return age < 0 || age >= CACHE_MAX_AGE_MS;
}

/** A failed save loses nothing but the copy, so it never throws. */
export async function writeCache({ filePath, cache }: { filePath: string; cache: VoiceCache }) {
  try {
    await writeFileAtomic({
      filePath,
      content: JSON.stringify(cache)
    });
  } catch {
    // The next answer is saved again
  }
}
