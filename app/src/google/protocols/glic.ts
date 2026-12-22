import type { Picture } from "@gemini-live/protocol/glic-payload";
import { z } from "@gemini-live/protocol/zod";

// The boundary between the app and the glic page's bridge (bridge/glic/glic_protocol.ts). That
// file declares TypeScript enums, which this package's erasable-only syntax cannot import, so the
// wire values are mirrored here as an as-const object and protocols.test.ts fails on drift.
// Every payload that crosses is loose data, so each is a zod schema checked on receipt.

export const GlicMessage = {
  START: "start",
  STOP: "stop",
  SET_MUTED: "setMuted",
  LIST_MICS: "listMics",
  SET_MIC: "setMic",
  BEGIN_ACTION: "beginAction",
  SUBMIT_AND_READ: "submitAndRead",
  HUSH_VOICE: "hushVoice",
  LIST_VOICES: "listVoices",
  PREVIEW_VOICE: "previewVoice",
  USE_VOICE: "useVoice",
  CLOSE_VOICES: "closeVoices",
  TOOL_RESULT: "toolResult",
  CALL_TOOL: "callTool",
  BOOTED: "booted",
  READY: "ready",
  STATE: "state",
  TRANSCRIPT: "transcript",
  LEVEL: "level",
  ERROR: "error",
  CAPTURE: "capture",
  DIAGNOSTIC: "diagnostic"
} as const;

// The failures the page reports by code; anything else is a message to show
export const PageError = {
  SIGNED_OUT: "signed-out",
  UNAVAILABLE: "unavailable",
  LIVE_BROKE: "live-broke"
} as const;

export const GlicState = {
  IDLE: "idle",
  LISTENING: "listening",
  RESUMING: "resuming"
} as const;

export const Direction = {
  ASSISTANT: "assistant",
  USER: "user"
} as const;

export const glicStateSchema = z.enum(GlicState);

const microphoneSchema = z.object({
  id: z.string(),
  label: z.string()
});
export const microphonesSchema = z.array(microphoneSchema);

// One utterance so far; a later line with the same index revises it
export const transcriptLineSchema = z.object({
  text: z.string(),
  direction: z.enum(Direction),
  index: z.number().int()
});

// How loud the voice or the microphone is: its RMS, 0 to 1 (full scale)
export const levelReportSchema = z.object({
  rms: z.number(),
  isUser: z.boolean()
});

export const textAnswerSchema = z.object({
  text: z.string(),
  links: z.array(
    z.object({
      title: z.string(),
      url: z.string()
    })
  )
});

// A declared tool the model picked (bridge/glic/host/home_tools.ts), numbered so the result can
// come back as its own message: a Home switch takes longer than a request may wait
export const toolRequestSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  args: z.string()
});
export type ToolRequest = z.infer<typeof toolRequestSchema>;

// What the model reads back from a tool: a note on what happened, or why it could not run
export type ToolResult =
  | {
      ok: true;
      note: string;
    }
  | { error: string };

// Payloads the page sends or answers with are `unknown` here and checked with the schemas above
export interface GlicProtocolMap {
  [GlicMessage.START](): void;
  [GlicMessage.STOP](): void;
  [GlicMessage.SET_MUTED](muted: boolean): void;
  [GlicMessage.LIST_MICS](): unknown;
  [GlicMessage.SET_MIC](id: string | null): void;
  [GlicMessage.LIST_VOICES](): unknown;
  [GlicMessage.PREVIEW_VOICE](voice: string): void;
  [GlicMessage.USE_VOICE](voice: string): void;
  [GlicMessage.CLOSE_VOICES](): void;
  // Switches to text mode; whether a focused, empty text box is ready for typing
  [GlicMessage.BEGIN_ACTION](): unknown;
  // Submits the typed request; the answer and its links
  [GlicMessage.SUBMIT_AND_READ](): unknown;
  // Silences (true) or restores (false) Gemini's voice; the session keeps running either way
  [GlicMessage.HUSH_VOICE](hushed: boolean): void;
  // The result of a CALL_TOOL, by its id
  [GlicMessage.TOOL_RESULT](reply: { id: number; result: ToolResult }): void;
  // The model called a declared tool; answered with TOOL_RESULT
  [GlicMessage.CALL_TOOL](request: unknown): void;
  [GlicMessage.BOOTED](): void;
  [GlicMessage.READY](): void;
  [GlicMessage.STATE](state: unknown): void;
  [GlicMessage.TRANSCRIPT](line: unknown): void;
  [GlicMessage.LEVEL](level: unknown): void;
  [GlicMessage.ERROR](message: unknown): void;
  // A picture of the shared screen or camera; null when there is none
  [GlicMessage.CAPTURE](): Picture | null;
  // What the page found about itself, for the log
  [GlicMessage.DIAGNOSTIC](text: unknown): void;
}
