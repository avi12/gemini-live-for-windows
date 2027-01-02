import { EngineKind, LiveStatus } from "@gemini-live/protocol/view";

import type { Monitor, Region } from "@/contracts/monitor.ts";

// The one contract both engines satisfy (the Google account engine over the Gemini web client and
// the API-key engine over the public Live API). Mirrors ILiveEngine.cs; the pill controller
// builds the pill's view from these events and knows nothing else about an engine.

export { EngineKind, LiveStatus };

export interface FoundLink {
  readonly title: string;
  readonly uri: string;
}

export const LiveEventKind = {
  STATUS: "status",
  TRANSCRIPT: "transcript",
  LINKS: "links",
  LEVEL: "level",
  ENDED: "ended"
} as const;

// One typed event union instead of five callbacks; the controller switches on `kind`
export type LiveEvent =
  | {
      readonly kind: typeof LiveEventKind.STATUS;
      readonly status: string;
    }
  // All the words of one utterance so far. Both sides' go on side by side, whoever spoke last: what the
  // person said may be written down, or revised, once Gemini has begun to answer
  | {
      readonly kind: typeof LiveEventKind.TRANSCRIPT;
      // Which of the conversation's utterances the words are of: they take the place of the ones it had.
      // Without one they are whole as they come, and nothing is added to them
      readonly utterance?: number;
      readonly text: string;
      readonly isUser: boolean;
      // Only on the person's words, from an engine whose server says so: these are the last of the
      // utterance, and whatever comes next is a new one
      readonly isFinal?: boolean;
    }
  // Links an answer came with, beyond the ones the caption card finds in the spoken words
  | {
      readonly kind: typeof LiveEventKind.LINKS;
      readonly links: readonly FoundLink[];
    }
  // Audio RMS 0..1 (full scale = 1) for the glow; only sent when the engine reportsLevels
  | {
      readonly kind: typeof LiveEventKind.LEVEL;
      readonly rms: number;
      readonly isUser: boolean;
    }
  | {
      readonly kind: typeof LiveEventKind.ENDED;
      readonly reason: string;
    };

export type LiveEventListener = (event: LiveEvent) => void;

export interface LiveEngine {
  readonly kind: EngineKind;
  // False when Gemini's own client owns the audio, so there are no levels
  readonly reportsLevels: boolean;
  readonly monitor: Monitor;
  isMuted: boolean;
  // The part of the shared display Gemini sees, in the display's physical pixels, or undefined for
  // the whole display; Gemini keeps seeing it live until it is set back
  region: Region | undefined;

  // True while Gemini sees the webcam in place of the shared display
  readonly isCameraShared: boolean;

  onEvent(listener: LiveEventListener): () => void;
  // Shares the webcam instead of the display, or switches back; false when the camera could not be
  // opened (the display stays the source) or the engine has none
  useCamera(isOn: boolean): Promise<boolean>;
  // Resolves once Gemini is listening; the caller disposes the engine if it rejects
  start(): Promise<void>;
  // Shares another display, all of it (any region is dropped)
  share(monitor: Monitor): void;
  dispose(): Promise<void>;
}
