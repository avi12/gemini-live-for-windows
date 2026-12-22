import { z } from "@gemini-live/protocol/zod";

// The displays the pill lists and shares, part of the pill's view (../view.ts).

export const DEFAULT_REFRESH_RATE_HERTZ = 60;
const LARGEST_UNKNOWN_REFRESH_RATE_HERTZ = 1;

export const refreshRateSchema = z.number().int().positive();

export function knownRefreshRate(reportedHertz: number) {
  const isUnknown = !Number.isFinite(reportedHertz) || reportedHertz <= LARGEST_UNKNOWN_REFRESH_RATE_HERTZ;
  return isUnknown ? DEFAULT_REFRESH_RATE_HERTZ : Math.round(reportedHertz);
}

export const regionSchema = z.object({
  x: z.number().int(),
  y: z.number().int(),
  width: z.number().int().positive(),
  height: z.number().int().positive()
});

// The part of a window that is shown and takes clicks, in physical pixels from its top-left corner:
// a rectangle, an empty one (zero size) for none of it, or null for all of it
export const windowClipSchema = regionSchema
  .extend({
    width: z.number().int().nonnegative(),
    height: z.number().int().nonnegative()
  })
  .nullable();
export type WindowClip = z.infer<typeof windowClipSchema>;

// A clip that shows nothing and lets every click through to the windows below
export const NOTHING_SHOWN = {
  x: 0,
  y: 0,
  width: 0,
  height: 0
} as const satisfies WindowClip;

// A display the pill can dock on, however it is named. The work edges are where the taskbar leaves it
// free: they move when the taskbar comes back after a graphics driver reset, and the pill docks again on
// that change
export const dockableDisplaySchema = z.object({
  ...regionSchema.shape,
  index: z.number().int().positive(),
  isPrimary: z.boolean(),
  workRight: z.number().int(),
  workBottom: z.number().int(),
  refreshRateHertz: refreshRateSchema
});

export const displaySchema = z.object({
  ...dockableDisplaySchema.shape,
  id: z.string()
});

export type PillDisplay = z.infer<typeof displaySchema>;
