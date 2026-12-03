// What a bridge hands the next one is checked, never trusted: an older bridge may hand over another
// shape, and a part that does not fit is started afresh rather than misread.
import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

/**
 * A schema for a live object of the previous bridge, told apart by its methods. It only checks:
 * the object itself is used, never a parsed copy, which would lose its identity and state.
 */
export function withMethods<TObject>(methods: readonly string[]) {
  const hasMethods = createGuard(
    z.looseObject(Object.fromEntries(methods.map(name => [name, z.instanceof(Function)])))
  );
  return z.custom<TObject>(value => hasMethods(value));
}

/** A part of the handover: absent, or dropped when it does not fit. */
export function handoverPart<TSchema extends z.ZodType>(schema: TSchema) {
  return schema.optional().catch(undefined);
}
