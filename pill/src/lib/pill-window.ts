import { z } from "@gemini-live/protocol/zod";
import type { WindowHandle } from "winui-svelte/components";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";

// The one window kept: winui-svelte exports WindowHandle as a type only, so the state holds it in a map
// whose type carries it, instead of a field no schema could describe
const PILL_WINDOW_KEY = "pill";

// Handed over once at mount, so kept through dev hot swaps of this file
const kept = keptAcrossSwaps({
  name: "lib/pill-window",
  schema: z.object({
    windows: z.instanceof(Map<typeof PILL_WINDOW_KEY, WindowHandle>)
  }),
  create: () => ({ windows: new Map<typeof PILL_WINDOW_KEY, WindowHandle>() })
});

// The pill's own window, for the host that needs it (the app's UI worker moves and raises it)
export function setPillWindow(handle: WindowHandle | undefined) {
  if (!handle) {
    kept.windows.delete(PILL_WINDOW_KEY);
    return;
  }

  kept.windows.set(PILL_WINDOW_KEY, handle);
}

export function pillWindow() {
  return kept.windows.get(PILL_WINDOW_KEY);
}
