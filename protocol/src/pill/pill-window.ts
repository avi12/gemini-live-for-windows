import { z } from "@gemini-live/protocol/zod";

// The pill window's own messages, beside the view: bringing it to the front, moving it by a delta,
// and restoring the app that had focus before it.

export const WindowMessage = {
  BRING_TO_FRONT: "bringToFront",
  MOVE_BY: "moveBy",
  RESTORE_PREVIOUS_APP: "restorePreviousApp"
} as const;

export const moveByDataSchema = z.object({
  deltaX: z.number().int(),
  deltaY: z.number().int()
});

type MoveByData = z.infer<typeof moveByDataSchema>;

export interface WindowProtocol {
  [WindowMessage.BRING_TO_FRONT](): void;
  [WindowMessage.MOVE_BY](data: MoveByData): void;
  [WindowMessage.RESTORE_PREVIOUS_APP](): void;
}
