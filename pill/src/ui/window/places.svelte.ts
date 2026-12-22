import { z } from "@gemini-live/protocol/zod";
import { untrack } from "svelte";
import { SvelteMap, SvelteSet } from "svelte/reactivity";
import { control } from "winui-svelte";
import type { UIElement } from "winui-svelte/bindings/microsoft/ui/xaml/UIElement";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { collapse } from "@/ui/fold/collapse.svelte.ts";

export const PillPart = {
  PILL: "pill",
  ROOT: "root",
  SHARE: "share",
  MIC: "mic",
  GEAR: "gear",
  END: "end",
  COLLAPSE: "collapse"
} as const;
export type PillPart = (typeof PillPart)[keyof typeof PillPart];

// The buttons, whose places only feed the window's passthrough regions
export const BUTTON_PARTS = [PillPart.SHARE, PillPart.MIC, PillPart.GEAR, PillPart.END, PillPart.COLLAPSE] as const;

function isButtonPart(part: PillPart) {
  return BUTTON_PARTS.some(button => button === part);
}

interface MeasuredElement {
  actualWidth: number;
  actualHeight: number;
  xamlRoot: { content: UIElement | null } | null;
  transformToVisual(visual: UIElement): {
    transformPoint(point: { x: number; y: number }): {
      x: number;
      y: number;
    };
  };
  onLayoutUpdated(callback: () => void): () => void;
}

// A part's rectangle in the window's root, in device-independent pixels
export interface Place {
  x: number;
  y: number;
  width: number;
  height: number;
}

function isSamePlace({ first, second }: { first: Place; second: Place }) {
  return first.x === second.x && first.y === second.y && first.width === second.width && first.height === second.height;
}

// The parts measured so far, what measures each (so they can all be measured again on demand) and the
// elements themselves. Kept through dev hot swaps: the window's clip and click-through regions are
// made from them, and the tracked parts register only once.
const { places, measurers, elements } = keptAcrossSwaps({
  name: "ui/window/places",
  schema: z.object({
    places: z.instanceof(Map<PillPart, Place>),
    measurers: z.instanceof(Set<() => void>),
    elements: z.instanceof(Map<PillPart, MeasuredElement>)
  }),
  create: () => ({
    places: new SvelteMap<PillPart, Place>(),
    measurers: new SvelteSet<() => void>(),
    elements: new SvelteMap<PillPart, MeasuredElement>()
  })
});

/**
 * The window's root element, reached through a tracked part, for what needs the whole laid-out tree
 * (the accessibility audit of the dev window).
 *
 * @param part - A part that is on screen.
 */
export function windowRootOf(part: PillPart) {
  return elements.get(part)?.xamlRoot?.content ?? undefined;
}

/**
 * Measures every tracked part again. A part is otherwise measured only when a layout pass runs, and an
 * animation's transform (the entrance's rise) runs none: a part measured while it was risen stays at
 * that place after the animation ends, and the window's clip is worked out from it.
 */
export function measureParts() {
  for (const measure of measurers) {
    measure();
  }
}

export function trackPart(part: PillPart) {
  // A button slides with the capsule on every frame of a glide, and the regions it feeds are held
  // until the glide ends anyway (see PillWindow), so it is not measured on the way, only once it ends.
  // Each measure is a few WinRT calls per layout pass, and a glide makes one every frame.
  const isButton = isButtonPart(part);

  return control<MeasuredElement>(element => {
    function measure() {
      // Untracked: the first measure runs inside the attachment, which would re-run on every glide
      const isSkipped = isButton && untrack(() => collapse.isGliding);
      if (isSkipped) {
        return;
      }

      const root = element.xamlRoot?.content;
      const isRootMissing = root === undefined || root === null;
      if (isRootMissing) {
        return;
      }

      const origin = element.transformToVisual(root).transformPoint({
        x: 0,
        y: 0
      });
      const place = {
        x: origin.x,
        y: origin.y,
        width: element.actualWidth,
        height: element.actualHeight
      };
      // Any layout pass in the window calls this (the waveform makes one every tick): a place that has
      // not moved is left as it is, so what follows it (the window's regions) is not redone
      // Untracked: the first measure runs inside the attachment, which would otherwise re-run on its own write
      const known = untrack(() => places.get(part));
      const isSame =
        known !== undefined &&
        isSamePlace({
          first: known,
          second: place
        });
      if (isSame) {
        return;
      }

      places.set(part, place);
    }

    measure();
    elements.set(part, element);
    measurers.add(measure);
    const stopLayout = element.onLayoutUpdated(measure);
    // The layout pass that ends a glide can come before the glide is marked over, so a button is
    // measured again the moment it is
    const stopGlideWatch = isButton
      ? $effect.root(() => {
          $effect(() => {
            if (!collapse.isGliding) {
              untrack(measure);
            }
          });
        })
      : undefined;
    return () => {
      measurers.delete(measure);
      elements.delete(part);
      stopLayout();
      stopGlideWatch?.();
      places.delete(part);
    };
  });
}

export function placeOf(part: PillPart) {
  return places.get(part);
}
