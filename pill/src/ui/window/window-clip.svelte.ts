import { collapse } from "@/ui/fold/collapse.svelte.ts";
import { PillPart, placeOf } from "@/ui/window/places.svelte.ts";
import { RISE_ROOM } from "@/ui/window/window-dock.ts";
import { NOTHING_SHOWN, orbRegionOf, restRegionOf } from "@/ui/window/window-region.ts";

/**
 * What the window shows, for its `shownRegion`: with no pill drawn (hidden, or a render that failed),
 * nothing, so every click goes through; through the entrance, the exit and a fold's glide, all of it
 * (undefined); at rest, everything above the rise room; once the folded orb settles, only the orb.
 *
 * @param isEntered - Whether the entrance is over: the orb's place is measured through the entrance's
 * rise and scale, so a region taken then misses the orb where it settles.
 * @returns The region, in device-independent pixels from the content's top-left corner.
 */
export function shownRegionOf(isEntered: boolean) {
  const pill = placeOf(PillPart.PILL);
  const root = placeOf(PillPart.ROOT);
  const isDrawn = pill !== undefined && root !== undefined;
  if (!isDrawn) {
    return NOTHING_SHOWN;
  }

  const isMoving = !isEntered || collapse.isGliding;
  if (isMoving) {
    return undefined;
  }

  return collapse.isCollapsed
    ? orbRegionOf({
        pill,
        root
      })
    : restRegionOf({
        root,
        room: RISE_ROOM
      });
}
