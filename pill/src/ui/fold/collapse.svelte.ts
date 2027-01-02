import { z } from "@gemini-live/protocol/zod";
import { VOID_METHOD_SCHEMA } from "@gemini-live/protocol/zod-guard";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { announceFold } from "@/ui/fold/fold-listeners.ts";
import { FoldEvent, FoldKind, isFoldedForm, isFoldGliding, nextFold } from "@/ui/fold/fold-state.ts";
import { Motion } from "@/ui/motion/motion.ts";

// The width the unfolded pill and the caption card above it share, and so the window's width; every
// other width is the content's own
export const PILL_WIDTH = 468;

// The folded capsule is a circle as wide as the pill is tall (the orb); the capsule's width glides
// between this and PILL_WIDTH
export const ORB_WIDTH = 76;

// A switch that needs no glide (the width did not change) still ends, by this long after the click
const GLIDE_GUARD_MILLISECONDS = Motion.UNFOLD_MILLISECONDS + 120;

class Fold {
  kind: FoldKind = $state(FoldKind.UNFOLDED);
  // Drops the wait for the end of the glide, which a newer click starts over
  stopWaiting: (() => void) | undefined = undefined;
}

// Kept through dev hot swaps: a fold forgotten while the window stays clipped to the orb shows nothing
const fold = keptAcrossSwaps({
  name: "ui/fold/collapse",
  schema: z.object({
    kind: z.enum(FoldKind),
    stopWaiting: VOID_METHOD_SCHEMA.optional()
  }),
  create: () => new Fold()
});

const isCollapsed = $derived(isFoldedForm(fold.kind));
const isGliding = $derived(isFoldGliding(fold.kind));

// Whether the pill is folded down to its compact form: just an orb that unfolds it.
// The window never changes size for a fold (a resize blanks it for a frame): once the orb has settled
// the window is clipped to it, so the space beside it shows what is beneath and takes no clicks.
// `isGliding` is the capsule on its way, when the window must show all of itself (shownRegionOf).
export const collapse = {
  get isCollapsed() {
    return isCollapsed;
  },
  get isGliding() {
    return isGliding;
  }
};

export function toggleCollapse() {
  fold.stopWaiting?.();
  fold.kind = nextFold({
    kind: fold.kind,
    event: FoldEvent.CLICKED
  });
  announceFold(isFoldedForm(fold.kind));

  const timer = setTimeout(() => {
    fold.kind = nextFold({
      kind: fold.kind,
      event: FoldEvent.GLIDED
    });
  }, GLIDE_GUARD_MILLISECONDS);
  fold.stopWaiting = () => clearTimeout(timer);
}
