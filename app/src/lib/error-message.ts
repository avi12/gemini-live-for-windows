import { isError } from "@gemini-live/protocol/zod-guard";

export function errorMessage(error: unknown) {
  return isError(error) ? error.message : String(error);
}

/** What was thrown as an Error, for a rejection or a report that wants one */
export function toError(error: unknown) {
  return isError(error) ? error : new Error(errorMessage(error));
}
