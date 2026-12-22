// Every message between the glic page's bridge and the app (GlicHost), as a protocol map keyed by
// an enum. The app's side is app/src/google/protocols/glic.ts. What the app sends is checked with
// the schemas here before the page uses it.
import { type Picture, pictureSchema } from "@gemini-live/protocol/glic-payload";
import { z } from "@gemini-live/protocol/zod";

import { toolResultSchema } from "@/glic/host/home_tools";

export enum GlicMessage {
  // app → page
  START = "start",
  STOP = "stop",
  SET_MUTED = "setMuted",
  LIST_MICS = "listMics",
  SET_MIC = "setMic",
  BEGIN_ACTION = "beginAction",
  SUBMIT_AND_READ = "submitAndRead",
  HUSH_VOICE = "hushVoice",
  LIST_VOICES = "listVoices",
  PREVIEW_VOICE = "previewVoice",
  USE_VOICE = "useVoice",
  CLOSE_VOICES = "closeVoices",
  TOOL_RESULT = "toolResult",
  // page → app
  CALL_TOOL = "callTool",
  BOOTED = "booted",
  READY = "ready",
  STATE = "state",
  TRANSCRIPT = "transcript",
  LEVEL = "level",
  ERROR = "error",
  CAPTURE = "capture",
  DIAGNOSTIC = "diagnostic"
}

/**
 * What GlicMessage.ERROR carries. SignedOut, Unavailable and LiveBroke are codes GlicHost matches
 * on (PageError in C#) - waiting for a fresh session for the first two, reloading the page for the
 * third; the rest are shown to the user as they are.
 */
export enum ErrorMessage {
  SIGNED_OUT = "signed-out",
  UNAVAILABLE = "unavailable",
  LIVE_BROKE = "live-broke",
  PAGE_DID_NOT_START = "Gemini page did not start",
  LIVE_DID_NOT_START = "Gemini Live did not start (sign-in or rate limit)"
}

/** The Live states the page reports. */
export enum State {
  IDLE = "idle",
  LISTENING = "listening",
  RESUMING = "resuming"
}

/** Who spoke a transcript line. */
export enum Direction {
  ASSISTANT = "assistant",
  USER = "user"
}

export interface Microphone {
  id: string;
  label: string;
}

/** One utterance so far; a later line with the same index revises it. */
export interface TranscriptLine {
  text: string;
  direction: Direction;
  index: number;
}

/** How loud the voice or the microphone is: its RMS, 0 to 1 of full scale. */
export interface LevelReport {
  rms: number;
  isUser: boolean;
}

export const mutedSchema = z.boolean();
export const hushedSchema = z.boolean();

/** A declared tool the model picked, numbered so its result can come back as a separate message. */
export interface ToolRequest {
  id: number;
  name: string;
  args: string;
}

/** The app's answer to a ToolRequest; it runs as long as the tool takes, past any request timeout. */
export const toolReplySchema = z.object({
  id: z.number().int(),
  result: toolResultSchema
});
/** A voice by the name Gemini shows for it. */
export const voiceNameSchema = z.string();

/** The voices Gemini offers, and the one in use. */
export interface VoiceChoices {
  voices: {
    name: string;
    description: string;
  }[];
  current: string | null;
}

/** The picked microphone's id; null is Windows' default. */
export const microphoneIdSchema = z.string().nullable();

export const pictureReplySchema = pictureSchema.nullable();

/** A link in a text answer: a search result, a cited source, a page Gemini points at. */
export interface AnswerLink {
  title: string;
  url: string;
}

/** A text turn's answer, with the links its page showed (Live can only say them). */
export interface TextAnswer {
  text: string;
  links: AnswerLink[];
}

export interface GlicProtocolMap {
  [GlicMessage.START](): void;
  [GlicMessage.STOP](): void;
  [GlicMessage.SET_MUTED](muted: boolean): void;
  [GlicMessage.LIST_MICS](): Microphone[];
  [GlicMessage.SET_MIC](id: string | null): void;
  /** Switches to text mode; whether a focused, empty text box is ready for typing. */
  [GlicMessage.BEGIN_ACTION](): boolean;
  /** Submits the typed request; the answer and its links. */
  [GlicMessage.SUBMIT_AND_READ](): TextAnswer;
  /** Silences (true) or restores (false) Gemini's voice; the session keeps running either way. */
  [GlicMessage.HUSH_VOICE](hushed: boolean): void;
  /** Opens Gemini's voice picker, which stays up until USE_VOICE or CLOSE_VOICES. */
  [GlicMessage.LIST_VOICES](): VoiceChoices;
  /** Plays a voice's sample. */
  [GlicMessage.PREVIEW_VOICE](voice: string): void;
  /** Keeps a voice on the account. */
  [GlicMessage.USE_VOICE](voice: string): void;
  [GlicMessage.CLOSE_VOICES](): void;
  /** The result of a CALL_TOOL, by its id. */
  [GlicMessage.TOOL_RESULT](reply: z.infer<typeof toolReplySchema>): void;
  /** The model called a declared tool; the app runs it and answers with TOOL_RESULT. */
  [GlicMessage.CALL_TOOL](request: ToolRequest): void;

  [GlicMessage.BOOTED](): void;
  [GlicMessage.READY](): void;
  [GlicMessage.STATE](state: State): void;
  [GlicMessage.TRANSCRIPT](line: TranscriptLine): void;
  [GlicMessage.LEVEL](level: LevelReport): void;
  /** A failure: one of ErrorMessage's codes, or a message to show. */
  [GlicMessage.ERROR](message: ErrorMessage): void;
  /** A picture of the shared screen or camera; null when there is none. */
  [GlicMessage.CAPTURE](): Picture | null;
  /** What the page found about itself, for the host's log. */
  [GlicMessage.DIAGNOSTIC](text: string): void;
}
