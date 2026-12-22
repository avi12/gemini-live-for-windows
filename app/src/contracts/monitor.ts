import { dockableDisplaySchema, type regionSchema } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

// One physical display, in physical pixels (the process is per-monitor DPI aware), under the name
// Windows gives it
export const monitorSchema = z.object({
  ...dockableDisplaySchema.shape,
  deviceName: z.string()
});

export type Monitor = z.infer<typeof monitorSchema>;

export type Region = z.infer<typeof regionSchema>;

export function monitorName(monitor: Monitor) {
  return `Display ${monitor.index}`;
}
