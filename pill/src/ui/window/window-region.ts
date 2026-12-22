import type { Place } from "@/ui/window/places.svelte.ts";

// What the window shows, in device-independent pixels from its content's top-left corner (the root, as
// places are measured): winui-svelte cuts the window to it, inside the content's own rectangle. The rise
// room below the pill (window-dock.ts) is left out at rest, and the folded orb, whose card and capsule
// stay in the layout (unseen), is shown alone.
const CLIP_MARGIN = 1;

/** Shows nothing and lets every click through: no pill is drawn. */
export const NOTHING_SHOWN = {
  x: 0,
  y: 0,
  width: 0,
  height: 0
};

/**
 * The window at rest: all of the content above the rise room.
 *
 * @param options - The root's place and the rise room.
 * @returns The region.
 */
export function restRegionOf({ root, room }: { root: Place; room: number }) {
  return {
    x: 0,
    y: 0,
    width: root.width,
    height: Math.max(0, root.height - room)
  };
}

/**
 * The folded orb, with a small margin.
 *
 * @param pill - The orb's place.
 * @returns The region.
 */
export function orbRegionOf(pill: Place) {
  return {
    x: pill.x - CLIP_MARGIN,
    y: pill.y - CLIP_MARGIN,
    width: pill.width + CLIP_MARGIN * 2,
    height: pill.height + CLIP_MARGIN * 2
  };
}
