import { z } from "@gemini-live/protocol/zod";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { announceFold } from "@/ui/fold/fold-listeners.ts";
import { Motion } from "@/ui/motion/motion.ts";

// The width the unfolded pill and the caption card above it share, and so the window's width; every
// other width is the content's own
export const PILL_WIDTH = 468;

// The folded capsule is a circle as wide as the pill is tall (the orb); the capsule's width glides
// between this and PILL_WIDTH
export const ORB_WIDTH = 76;

// A switch that needs no glide (the width did not change) still ends, by this long after the click
const GLIDE_GUARD_MILLISECONDS = Motion.UNFOLD_MILLISECONDS + 120;

// Whether the pill is folded down to its compact form: just an orb that unfolds it.
// The window never changes size for a fold (a resize blanks it for a frame): once the orb has settled
// the window is clipped to it, so the space beside it shows what is beneath and takes no clicks.
// `isGliding` is the capsule on its way, when the window must show all of itself.
class CollapseState {
  isCollapsed = $state(false);
  isGliding = $state(false);
  // What the latest click asked for, and which click that was: rapid clicks each flip what is wanted
  // at once, and only the latest one's work (and timer) take effect
  isFoldWanted = false;
  latestClick = 0;
}

// Kept through dev hot swaps: a fold forgotten while the window stays clipped to the orb shows nothing
export const collapse = keptAcrossSwaps({
  name: "ui/fold/collapse",
  schema: z.object({
    isCollapsed: z.boolean(),
    isGliding: z.boolean(),
    isFoldWanted: z.boolean(),
    latestClick: z.number()
  }),
  create: () => new CollapseState()
});

export function toggleCollapse() {
  collapse.isFoldWanted = !collapse.isFoldWanted;
  collapse.latestClick += 1;
  const click = collapse.latestClick;
  const { isFoldWanted } = collapse;
  // Gliding, the window shows all of itself (shownRegionOf), so the capsule grows into it
  collapse.isGliding = true;
  collapse.isCollapsed = isFoldWanted;
  announceFold(isFoldWanted);

  setTimeout(() => {
    if (click === collapse.latestClick) {
      collapse.isGliding = false;
    }
  }, GLIDE_GUARD_MILLISECONDS);
}
