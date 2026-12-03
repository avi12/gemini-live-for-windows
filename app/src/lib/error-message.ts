import { isError } from "@gemini-live/protocol/zod-guard";

export function errorMessage(error: unknown) {
  return isError(error) ? error.message : String(error);
}
