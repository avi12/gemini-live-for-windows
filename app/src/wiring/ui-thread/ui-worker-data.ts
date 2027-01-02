import { MessagePort } from "node:worker_threads";

import { z } from "@gemini-live/protocol/zod";

// What the main thread hands the UI worker: one port per link.
// Both threads read it through this schema, so the two ends cannot drift apart.
export const uiWorkerDataSchema = z.object({
  ports: z.object({
    pill: z.instanceof(MessagePort),
    overlays: z.instanceof(MessagePort),
    google: z.instanceof(MessagePort),
    entry: z.instanceof(MessagePort)
  }),
  isDebugging: z.boolean()
});

export type UiWorkerData = z.infer<typeof uiWorkerDataSchema>;
