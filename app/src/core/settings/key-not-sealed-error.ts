import { errorMessage } from "@/lib/error-message.ts";

/** Windows would not seal the API key, so nothing is kept of it. A key that only could not be written is in use. */
export class KeyNotSealedError extends Error {
  constructor(cause: unknown) {
    super(`the API key could not be sealed: ${errorMessage(cause)}`, { cause });
    this.name = "KeyNotSealedError";
  }
}
