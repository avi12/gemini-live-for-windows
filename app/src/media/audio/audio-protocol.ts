import { z } from "@gemini-live/protocol/zod";

// The two directions of the audio worker's message port. Both ends parse what they receive: the
// worker is a thread boundary, and a malformed message must fail loudly, not play garbage.
export const AudioCommandKind = {
  START: "start",
  PLAY: "play",
  FLUSH: "flush",
  MUTE: "mute",
  DISPOSE: "dispose"
} as const;

export const AudioEventKind = {
  STARTED: "started",
  // What was asked for could not be done
  FAILED: "failed",
  // What was playing broke off. Not `failed`: another graph may be opening by then, and it is not that one's
  BROKEN: "broken",
  MIC_CHUNK: "micChunk",
  MIC_LEVEL: "micLevel",
  SPEAKER_LEVEL: "speakerLevel",
  DISPOSED: "disposed",
  // Said by the link for the worker: its thread is over, and answers nothing any more
  THREAD_ENDED: "threadEnded"
} as const;

export const audioCommandSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(AudioCommandKind.START),
    // Windows device ids; null is Windows' default
    microphoneId: z.string().nullable(),
    speakerId: z.string().nullable(),
    isLoopback: z.boolean()
  }),
  z.object({
    kind: z.literal(AudioCommandKind.PLAY),
    pcm16: z.instanceof(Uint8Array)
  }),
  z.object({ kind: z.literal(AudioCommandKind.FLUSH) }),
  z.object({
    kind: z.literal(AudioCommandKind.MUTE),
    isMuted: z.boolean()
  }),
  z.object({ kind: z.literal(AudioCommandKind.DISPOSE) })
]);

export const audioEventSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal(AudioEventKind.STARTED) }),
  z.object({
    kind: z.literal(AudioEventKind.FAILED),
    message: z.string()
  }),
  z.object({
    kind: z.literal(AudioEventKind.BROKEN),
    message: z.string()
  }),
  z.object({
    kind: z.literal(AudioEventKind.MIC_CHUNK),
    pcm16: z.instanceof(Uint8Array)
  }),
  z.object({
    kind: z.literal(AudioEventKind.MIC_LEVEL),
    rms: z.number()
  }),
  z.object({
    kind: z.literal(AudioEventKind.SPEAKER_LEVEL),
    rms: z.number()
  }),
  z.object({ kind: z.literal(AudioEventKind.DISPOSED) }),
  z.object({
    kind: z.literal(AudioEventKind.THREAD_ENDED),
    message: z.string()
  })
]);

export type AudioCommand = z.infer<typeof audioCommandSchema>;
export type AudioEvent = z.infer<typeof audioEventSchema>;
