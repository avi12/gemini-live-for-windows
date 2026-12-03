// Live timeouts. Glic disconnects Live on four client flags (BardChatUi's live_mode module reads
// them when its first session starts): 30 s in "listening" with no speech, 7 s of a silent mic
// (which a mute is), and a 1 h privacy cap. A session here ends only when the user ends it, so
// rewrite those flags before Live first reads them. Flag objects keep their numeric key across
// releases while their minified names change, so find them by key in the shared namespace.

import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

const DAY_S = 24 * 60 * 60;
const DAY_MS = DAY_S * 1000;
const LIVE_TIMEOUT_FLAGS: Record<string, number> = {
  45681081: DAY_S, // inactivity in "listening", seconds
  45681082: DAY_S, // same, while a tab is shared, seconds
  45687231: DAY_MS, // mic silence, ms
  45677155: DAY_MS // privacy cap, ms
};

declare global {
  interface Window {
    default_BardChatUi?: Record<string, unknown>;
  }
}

/** One of Glic's client flags (BardChatUi), told apart by its numeric key. */
const isClientFlag = createGuard(z.object({ key: z.string() }));

/**
 * Makes a flag answer `value` whatever the server sent. The flag service reads a value through one
 * of the flag class's own methods, under a minified name that changes, so each of them is shadowed;
 * defaultValue and ctor cover the plain-object flags of earlier releases.
 */
function pinFlag({ flag, value }: { flag: object; value: number }) {
  const prototype: object = Object.getPrototypeOf(flag);
  const isPlainObject = prototype === Object.prototype;
  const methods = isPlainObject ? [] : Object.getOwnPropertyNames(prototype).filter(name => name !== "constructor");
  const readers = ["ctor", ...methods].map(name => [name, () => value]);
  Object.assign(flag, Object.fromEntries(readers), { defaultValue: value });
}

let hasPatchedTimeouts = false;

/** Rewrites Glic's Live timeout flags; true once all were found. */
export function patchLiveTimeouts() {
  if (hasPatchedTimeouts) {
    return true;
  }

  const namespace = window.default_BardChatUi;
  if (!namespace) {
    return false;
  }

  let found = 0;
  for (const flag of Object.values(namespace)) {
    if (!isClientFlag(flag)) {
      continue;
    }

    const value = LIVE_TIMEOUT_FLAGS[flag.key];
    if (value === undefined) {
      continue;
    }

    pinFlag({
      flag,
      value
    });
    found++;
  }
  hasPatchedTimeouts = found === Object.keys(LIVE_TIMEOUT_FLAGS).length;
  return hasPatchedTimeouts;
}
