import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { writeCache } from "@/anonymous/voices/cache.ts";
import type { PublicVoice } from "@/anonymous/voices/parse.ts";

function failureOfError(error: unknown) {
  return error instanceof AnonymousError ? error.failure : AnonymousFailure.UNREACHABLE;
}

/**
 * Asks the server for its list of voices and saves the answer. A failure is typed and leaves the saved
 * list as it is; a robot check is reported and never retried.
 */
export async function fetchAndSaveVoices({
  filePath,
  fetchVoices,
  now = Date.now
}: {
  filePath: string;
  fetchVoices: () => Promise<PublicVoice[]>;
  now?: () => number;
}) {
  try {
    const voices = await fetchVoices();
    // A list that names no voice is not the list
    if (voices.length === 0) {
      return { failure: AnonymousFailure.UNEXPECTED_RESPONSE };
    }

    await writeCache({
      filePath,
      cache: {
        fetchedAt: now(),
        voices
      }
    });
    return { voices };
  } catch (error) {
    return { failure: failureOfError(error) };
  }
}

export type FetchedVoices = Awaited<ReturnType<typeof fetchAndSaveVoices>>;
