import { FRAME_INTERVAL_MS } from "@/live/api/constants.ts";

import type { createFrameSender } from "./frame-sender.ts";

// Each quiet tick waits this much longer, up to the cap, so a still screen is grabbed and encoded
// less often; the first change snaps the pace back to FRAME_INTERVAL_MS.
const QUIET_STEP_MS = FRAME_INTERVAL_MS;
const MAX_QUIET_INTERVAL_MS = 3 * FRAME_INTERVAL_MS;

// Ticks the frame sender about once a second while the screen moves and backs off to every few
// seconds while it does not. A tick still waiting on its screen grab makes the next one skip, so slow
// captures never pile up behind each other.
export function createFrameLoop(frames: ReturnType<typeof createFrameSender>) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let intervalMs = FRAME_INTERVAL_MS;
  let isStopped = false;

  async function tick() {
    const isChanged = await frames.tick();
    intervalMs = isChanged ? FRAME_INTERVAL_MS : Math.min(intervalMs + QUIET_STEP_MS, MAX_QUIET_INTERVAL_MS);
  }

  async function run() {
    try {
      await tick();
    } finally {
      if (!isStopped) {
        timer = setTimeout(() => {
          void run();
        }, intervalMs);
      }
    }
  }

  return {
    start() {
      void run();
    },
    stop() {
      isStopped = true;
      clearTimeout(timer);
    }
  };
}
