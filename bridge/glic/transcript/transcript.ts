// The transcript the app shows, from either source: the Live wire (live_wire.ts) or, without it,
// Glic's captions (captions.ts). Each relays an utterance's current full text keyed by its index.
import { z } from "@gemini-live/protocol/zod";

import { Direction, type TranscriptLine } from "@/glic/glic_protocol";
import { collapseWhitespace } from "@/shared/text";

export const utteranceSchema = z.object({
  direction: z.enum(Direction),
  text: z.string()
});
export type Utterance = z.infer<typeof utteranceSchema>;

/** What the relay hands a newer bridge: what it last sent per index. */
export const relayHandoverSchema = z.array(z.string().optional());
type RelayHandover = z.infer<typeof relayHandoverSchema>;

interface TranscriptRelay {
  /** Sends the utterance at `index` unless it is empty or unchanged since it was last sent. */
  relay(index: number, utterance: Utterance): void;
  /** Forgets what was sent; indices restart at 0. */
  reset(): void;
  handOver(): RelayHandover;
}

export function transcriptRelay({
  send,
  handover
}: {
  send: (line: TranscriptLine) => void;
  handover: RelayHandover | undefined;
}) {
  /** Last text relayed per index, to send only changes. */
  let relayed: RelayHandover = handover ?? [];
  return {
    relay(index, { direction, text }) {
      const trimmed = collapseWhitespace(text);
      const isUnchangedLine = !trimmed || relayed[index] === trimmed;
      if (isUnchangedLine) {
        return;
      }

      relayed[index] = trimmed;
      send({
        text: trimmed,
        direction,
        index
      });
    },
    reset() {
      relayed = [];
    },
    handOver: () => relayed
  } satisfies TranscriptRelay;
}
