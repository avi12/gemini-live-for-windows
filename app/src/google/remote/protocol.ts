import { ConnectionMethod, googleAccountSchema, namedSchema, regionSchema } from "@gemini-live/protocol/view";
import type { VoiceChoices } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";
import type { ProtocolWithReturn } from "winui-svelte/messaging";

import { LiveEventKind } from "@/contracts/live-engine.ts";
import type { LiveEvent } from "@/contracts/live-engine.ts";
import { monitorSchema } from "@/contracts/monitor.ts";

// The Google engine lives on the UI worker (its WebView2 pages are WinUI controls and need that
// thread); the pill controller on the main thread reaches it over this link. One engine runs at a
// time, but a stale one may still be winding down, so every message names its engine.
export const GoogleMessage = {
  // Main thread to the UI worker
  CREATE_ENGINE: "google/createEngine",
  START: "google/start",
  DISPOSE: "google/dispose",
  SET_MUTED: "google/setMuted",
  SHARE: "google/share",
  SET_REGION: "google/setRegion",
  USE_CAMERA: "google/useCamera",
  LIST_MICROPHONES: "google/listMicrophones",
  SELECT_MICROPHONE: "google/selectMicrophone",
  LIST_VOICES: "google/listVoices",
  PREVIEW_VOICE: "google/previewVoice",
  USE_VOICE: "google/useVoice",
  CLOSE_VOICES: "google/closeVoices",
  SIGN_IN: "google/signIn",
  SIGN_OUT: "google/signOut",
  SET_GOOGLE_WAY: "google/setGoogleWay",
  // UI worker to the main thread
  EVENT: "google/event",
  EXTENSION_NEEDED: "google/extensionNeeded",
  SIGNED_IN: "google/signedIn",
  EXTENSION_LINK: "google/extensionLink",
  // Main thread asks whether an extension is linked now
  EXTENSION_LINK_STATE: "google/extensionLinkState"
} as const;

export const engineRefSchema = z.object({ engineId: z.number().int() });
type EngineRef = z.infer<typeof engineRefSchema>;

export const createEngineSchema = z.object({
  ...engineRefSchema.shape,
  monitor: monitorSchema
});
type CreateEngine = z.infer<typeof createEngineSchema>;

export const setMutedSchema = z.object({
  ...engineRefSchema.shape,
  isMuted: z.boolean()
});
type SetMuted = z.infer<typeof setMutedSchema>;

export const shareSchema = z.object({
  ...engineRefSchema.shape,
  monitor: monitorSchema
});
type Share = z.infer<typeof shareSchema>;

export const setRegionSchema = z.object({
  ...engineRefSchema.shape,
  region: regionSchema.nullable()
});
type SetRegion = z.infer<typeof setRegionSchema>;

export const useCameraSchema = z.object({
  ...engineRefSchema.shape,
  isOn: z.boolean()
});
type UseCamera = z.infer<typeof useCameraSchema>;

export const selectMicrophoneSchema = z.object({ id: z.string().nullable() });
type SelectMicrophone = z.infer<typeof selectMicrophoneSchema>;

export const voiceSchema = z.object({ voice: z.string() });
type Voice = z.infer<typeof voiceSchema>;

export const setGoogleWaySchema = z.object({ way: z.enum([ConnectionMethod.SIGN_IN, ConnectionMethod.EXTENSION]) });
type SetGoogleWay = z.infer<typeof setGoogleWaySchema>;

// The yes or no a question is answered with
export const flagReplySchema = z.boolean();

export const microphonesSchema = z.array(namedSchema);
export type Microphones = z.infer<typeof microphonesSchema>;

export const liveEventSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal(LiveEventKind.STATUS),
    status: z.string()
  }),
  z.object({
    kind: z.literal(LiveEventKind.TRANSCRIPT),
    text: z.string(),
    isUser: z.boolean()
  }),
  z.object({
    kind: z.literal(LiveEventKind.LINKS),
    links: z.array(
      z.object({
        title: z.string(),
        uri: z.string()
      })
    )
  }),
  z.object({
    kind: z.literal(LiveEventKind.LEVEL),
    rms: z.number(),
    isUser: z.boolean()
  }),
  z.object({
    kind: z.literal(LiveEventKind.ENDED),
    reason: z.string()
  })
]) satisfies z.ZodType<LiveEvent>;

export const engineEventSchema = z.object({
  ...engineRefSchema.shape,
  event: liveEventSchema
});
type EngineEvent = z.infer<typeof engineEventSchema>;

export const extensionNeededSchema = z.object({
  ...engineRefSchema.shape,
  isNeeded: z.boolean()
});
type ExtensionNeeded = z.infer<typeof extensionNeededSchema>;

// Sent when the sign-in window finishes: who signed in, or null when Google did not say
export const signedInSchema = z.object({ account: googleAccountSchema.nullable() });
type SignedIn = z.infer<typeof signedInSchema>;

// Sent when the browser extension links or unlinks
export const extensionLinkSchema = z.object({ isLinked: z.boolean() });
type ExtensionLink = z.infer<typeof extensionLinkSchema>;

export interface GoogleProtocol {
  [GoogleMessage.CREATE_ENGINE]: ProtocolWithReturn<CreateEngine, void>;
  // Answered once Gemini is listening, or rejected with why it is not
  [GoogleMessage.START]: ProtocolWithReturn<EngineRef, void>;
  [GoogleMessage.DISPOSE]: ProtocolWithReturn<EngineRef, void>;
  [GoogleMessage.SET_MUTED]: ProtocolWithReturn<SetMuted, void>;
  [GoogleMessage.SHARE]: ProtocolWithReturn<Share, void>;
  [GoogleMessage.SET_REGION]: ProtocolWithReturn<SetRegion, void>;
  // Whether the camera is now the source
  [GoogleMessage.USE_CAMERA]: ProtocolWithReturn<UseCamera, boolean>;
  [GoogleMessage.LIST_MICROPHONES]: ProtocolWithReturn<void, Microphones>;
  [GoogleMessage.SELECT_MICROPHONE]: ProtocolWithReturn<SelectMicrophone, void>;
  [GoogleMessage.LIST_VOICES]: ProtocolWithReturn<void, VoiceChoices>;
  [GoogleMessage.PREVIEW_VOICE]: ProtocolWithReturn<Voice, void>;
  [GoogleMessage.USE_VOICE]: ProtocolWithReturn<Voice, void>;
  [GoogleMessage.CLOSE_VOICES]: ProtocolWithReturn<void, void>;
  [GoogleMessage.SIGN_IN]: ProtocolWithReturn<void, void>;
  [GoogleMessage.SIGN_OUT]: ProtocolWithReturn<void, void>;
  [GoogleMessage.SET_GOOGLE_WAY]: ProtocolWithReturn<SetGoogleWay, void>;
  [GoogleMessage.EVENT]: ProtocolWithReturn<EngineEvent, void>;
  [GoogleMessage.EXTENSION_NEEDED]: ProtocolWithReturn<ExtensionNeeded, void>;
  [GoogleMessage.SIGNED_IN]: ProtocolWithReturn<SignedIn, void>;
  [GoogleMessage.EXTENSION_LINK]: ProtocolWithReturn<ExtensionLink, void>;
  [GoogleMessage.EXTENSION_LINK_STATE]: ProtocolWithReturn<void, boolean>;
}
