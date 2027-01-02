import { createHash } from "node:crypto";

import type { Monitor, Region } from "@/contracts/monitor.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { FRAME_REFRESH_MS } from "@/live/api/constants.ts";
import type { LogSink, ScreenSource, ScreenTarget } from "@/live/ports.ts";

interface FrameSenderDeps {
  readonly source: ScreenSource;
  readonly monitor: Monitor;
  // Whether the still is on its way: no connection may be there to take it
  readonly send: (jpeg: Uint8Array) => boolean;
  readonly now: () => number;
  readonly log: LogSink;
}

interface SentFrame {
  readonly hash: string;
  readonly at: number;
}

function hashOf(jpeg: Uint8Array) {
  return createHash("sha256").update(jpeg).digest("hex");
}

// Pushes stills of one monitor on each tick, the shape of "video" Gemini Live uses on every
// platform. Unchanged frames are skipped, with a periodic refresh so the model's context never
// goes stale. The target is one immutable snapshot swapped whole, so a tick never pairs one
// display with another's region.
export function createFrameSender({ source, monitor, send, now, log }: FrameSenderDeps) {
  let target: ScreenTarget = {
    monitor,
    region: undefined
  };
  // What Gemini last saw of this target; undefined until it has seen any of it
  let lastSent: SentFrame | undefined;

  function aimAt(next: ScreenTarget) {
    target = next;
    lastSent = undefined;
  }

  async function capture(snapshot: ScreenTarget) {
    try {
      return await source.capture(snapshot);
    } catch (error) {
      log(`screen capture failed: ${errorMessage(error)}`);
      return undefined;
    }
  }

  // Whether there is more to show, so the next tick is worth having soon
  async function tick() {
    const grabbed = target;
    const jpeg = await capture(grabbed);
    // Something else is shared by now, and this is a picture of what was left
    const isLeft = grabbed !== target;
    if (isLeft) {
      return true;
    }

    if (!jpeg) {
      return false;
    }

    const last = lastSent;
    const hash = hashOf(jpeg);
    const isUnchanged = last?.hash === hash;
    const isFresh = isUnchanged && now() - last.at < FRAME_REFRESH_MS;
    if (isFresh) {
      return false;
    }

    // Only what went out counts as seen
    const isSent = send(jpeg);
    if (!isSent) {
      return true;
    }

    lastSent = {
      hash,
      at: now()
    };
    return !isUnchanged;
  }

  return {
    tick,
    // Whoever is shown the stills from now on has seen none of them
    forget() {
      lastSent = undefined;
    },
    get monitor() {
      return target.monitor;
    },
    get region() {
      return target.region;
    },
    set region(region: Region | undefined) {
      aimAt({
        ...target,
        region
      });
    },
    share(next: Monitor) {
      aimAt({
        monitor: next,
        region: undefined
      });
    }
  };
}
