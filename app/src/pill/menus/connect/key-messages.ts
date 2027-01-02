import { KeyFailure } from "@/live/api/check-api-key.ts";

// What the key box says when a key is not taken: what is wrong, and what to do about it
export const KEY_FAILURE_MESSAGE = {
  [KeyFailure.REFUSED]: "Gemini didn't accept that key. Check that you copied all of it, then try again.",
  [KeyFailure.UNREACHABLE]: "Couldn't reach Gemini to check the key. Check your connection, then try again.",
  [KeyFailure.TIMED_OUT]: "Gemini took too long to answer. Try again in a moment."
} as const satisfies Record<KeyFailure, string>;

// A check that broke in a way nobody planned for still ends in a message, never a box that waits forever
export const KEY_CHECK_BROKE_MESSAGE = "Something went wrong while checking the key. Try again.";

// Gemini took the key, but it is only ever kept encrypted
export const KEY_NOT_SEALED_MESSAGE = "Windows couldn't encrypt that key, so it wasn't saved. Try again.";
