import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

const KEY_PREFIX = "gemini-live.kept.";

const isObject = createGuard(z.custom<object>(value => typeof value === "object" && value !== null));

/**
 * A module's state that must outlive the module: what it is handed once at start (the host's link, the
 * window, the clipper) or what it has running (timers, captures). A dev hot swap evaluates a changed
 * file again, and its `let`s and `$state`s start over: a pill that lost its link reads the empty view and
 * hides until the app restarts. This keeps one object per `name` on the thread, which every evaluation of
 * the module reaches; in the bundle the module evaluates once, so it is just the created object.
 *
 * Put every piece of a module's mutable state in it; module-level `let`s that hold such state are the bug
 * this exists to prevent.
 *
 * @param name - Unique per module (its path from src is a good choice).
 * @param create - Makes the state the first time.
 */
export function keptAcrossSwaps<T extends object>({ name, create }: { name: string; create: () => T }) {
  const key = Symbol.for(`${KEY_PREFIX}${name}`);
  const isKept = createGuard(z.custom<T>(isObject));
  const existing: unknown = Object.getOwnPropertyDescriptor(globalThis, key)?.value;
  if (isKept(existing)) {
    return existing;
  }

  const created = create();
  Object.defineProperty(globalThis, key, { value: created });
  return created;
}
