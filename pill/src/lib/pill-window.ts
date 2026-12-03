import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillRegion, WindowClipper } from "@gemini-live/protocol/view";
import type { WindowHandle } from "winui-svelte/components";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { sendAction } from "@/lib/view.svelte.ts";

interface PillWindowState {
  current: WindowHandle | undefined;
  clipper: WindowClipper | undefined;
}

// Handed over once at mount, so kept through dev hot swaps of this file
const kept = keptAcrossSwaps<PillWindowState>({
  name: "lib/pill-window",
  create: () => ({
    current: undefined,
    clipper: undefined
  })
});

// The pill's own window, for the host that needs it (the app's UI worker moves and raises it)
export function setPillWindow(handle: WindowHandle | undefined) {
  kept.current = handle;
}

export function pillWindow() {
  return kept.current;
}

// A host on the pill's own thread hands its clipper over at mount
export function setWindowClipper(clip: WindowClipper | undefined) {
  kept.clipper = clip;
}

/**
 * Clips the pill's window to `region`, or shows all of it for null. With a clipper on this thread it
 * happens at once; otherwise the host is asked, which takes a trip through its main thread (the
 * unfold waited most of a second on that before it could start).
 *
 * @param region - The part to show, or null for the whole window.
 */
export async function clipPillWindow(region: PillRegion | null) {
  const hwnd = kept.current?.appWindow.id.value;
  const clip = kept.clipper;
  const isLocal = clip !== undefined && hwnd !== undefined;
  if (isLocal) {
    clip({
      hwnd,
      region
    });
    return;
  }

  await sendAction({
    kind: PillActionKind.CLIP_TO,
    region
  });
}
