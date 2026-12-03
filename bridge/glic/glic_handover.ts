// What a glic bridge hands the one injected after it (a hot swap in dev), so a running Live session
// carries on: each part is checked on its own, and one that does not fit is started afresh.
import { z } from "@gemini-live/protocol/zod";

import { bootHandoverSchema } from "@/glic/host/bootstrap";
import { hostHandoverSchema } from "@/glic/host/glic_host";
import { liveHandoverSchema } from "@/glic/live/live_control";
import { toneHandoverSchema } from "@/glic/live/tone_gate";
import { micHandoverSchema } from "@/glic/mic/desktop_mic";
import { wireHandoverSchema } from "@/glic/transcript/live_wire";
import { relayHandoverSchema } from "@/glic/transcript/transcript";
import { handoverPart } from "@/shared/handover";

const glicHandoverSchema = z.object({
  tones: handoverPart(toneHandoverSchema),
  mic: handoverPart(micHandoverSchema),
  host: handoverPart(hostHandoverSchema),
  boot: handoverPart(bootHandoverSchema),
  wire: handoverPart(wireHandoverSchema),
  transcript: handoverPart(relayHandoverSchema),
  live: handoverPart(liveHandoverSchema),
  isUnavailableReported: handoverPart(z.boolean())
});

export type GlicHandover = z.infer<typeof glicHandoverSchema>;

const EMPTY_HANDOVER: GlicHandover = {};

/** What the previous bridge handed over, as far as it fits; nothing from a first install. */
export function readGlicHandover(handover: unknown) {
  const parsed = glicHandoverSchema.safeParse(handover);
  return parsed.success ? parsed.data : EMPTY_HANDOVER;
}
