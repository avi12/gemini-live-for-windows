import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

/** The file system's error for a path that does not exist */
export const isMissingFileError = createGuard(
  z.instanceof(Error).refine(createGuard(z.looseObject({ code: z.literal("ENOENT") })))
);

const isCodedError = createGuard(z.looseObject({ code: z.string() }));

/** The code a Node API attaches to its errors (ENOENT, EBUSY, ...); undefined when it has none */
export function errorCode(error: unknown) {
  return isCodedError(error) ? error.code : undefined;
}
