import { z } from "@gemini-live/protocol/zod";
import { VOID_METHOD_SCHEMA } from "@gemini-live/protocol/zod-guard";

const CaptureLimit = {
  MIN_FRAMES_PER_SECOND: 1,
  MAX_FRAMES_PER_SECOND: 240,
  MAX_EDGE_PIXELS: 1024
} as const;

const MILLISECONDS_PER_SECOND = 1000;

const displayIdSchema = z.string().regex(/^\d+$/u, "a display id is a decimal number");

const framesPerSecondSchema = z
  .number()
  .min(CaptureLimit.MIN_FRAMES_PER_SECOND)
  .max(CaptureLimit.MAX_FRAMES_PER_SECOND);

const previewSizeSchema = z.object({
  width: z.number().int().positive().max(CaptureLimit.MAX_EDGE_PIXELS),
  height: z.number().int().positive().max(CaptureLimit.MAX_EDGE_PIXELS)
});

export const captureConfigSchema = z.object({
  displayId: displayIdSchema,
  targetFramesPerSecond: framesPerSecondSchema,
  size: previewSizeSchema
});

const captureTargetSchema = z.object({
  displayId: displayIdSchema,
  targetFramesPerSecond: framesPerSecondSchema
});

export const captureTargetsSchema = z.array(captureTargetSchema);

export type CaptureConfig = z.infer<typeof captureConfigSchema>;
export type CaptureTarget = z.infer<typeof captureTargetSchema>;
export type PreviewSize = z.infer<typeof previewSizeSchema>;

const previewFrameSchema = z
  .object({
    width: z.number(),
    height: z.number(),
    pixels: z.instanceof(Uint8Array)
  })
  .readonly();
export type PreviewFrame = z.infer<typeof previewFrameSchema>;

const captureSourceSchema = z.object({
  readNextFrame: z.function({
    input: [],
    output: previewFrameSchema.optional()
  }),
  close: VOID_METHOD_SCHEMA
});

const captureBridgeSchema = z.object({
  openSource: z.function({
    input: [captureConfigSchema],
    output: captureSourceSchema
  })
});
export type CaptureBridge = z.infer<typeof captureBridgeSchema>;

const previewDisplaySchema = z
  .object({
    id: z.string(),
    x: z.number(),
    y: z.number(),
    width: z.number(),
    height: z.number()
  })
  .readonly();

/** A preview source's shape. Check a live one with a guard, never parse it: a copy loses its state. */
export const previewSourceSchema = z.object({
  captureIdOf: z.function({
    input: [previewDisplaySchema],
    output: z.string().optional()
  }),
  bridge: captureBridgeSchema
});
export type PreviewSource = z.infer<typeof previewSourceSchema>;

/** A capture manager's shape. Check a live one with a guard, never parse it: a copy loses its feeds. */
export const captureManagerSchema = z.object({
  setOpen: z.function({
    input: [z.boolean()],
    output: z.void()
  }),
  setDisplays: z.function({
    input: [captureTargetsSchema.readonly()],
    output: z.void()
  }),
  stop: VOID_METHOD_SCHEMA
});

interface RepeatOptions {
  intervalMilliseconds: number;
  run: () => void;
}

export interface CaptureScheduler {
  repeat(options: RepeatOptions): () => void;
}

export function framePeriodMilliseconds(targetFramesPerSecond: number) {
  return MILLISECONDS_PER_SECOND / targetFramesPerSecond;
}
