import { DEFAULT_REFRESH_RATE_HERTZ, displaySchema, windowClipSchema } from "./pill/pill-display.ts";
import { z } from "./zod.ts";

// The pill's state, owned by the app's controller and sent to the Svelte window as a `view` snapshot,
// then `patch` messages (winui-svelte/state). This file, with the displays (pill/pill-display.ts) and
// the window's own messages (pill/pill-window.ts), is the single source of truth: both ends read the
// inferred types and validate with the schemas. Importers read all of it through this entry.
export {
  DEFAULT_REFRESH_RATE_HERTZ,
  dockableDisplaySchema,
  knownRefreshRate,
  NOTHING_SHOWN,
  type PillDisplay,
  refreshRateSchema,
  regionSchema,
  type WindowClip,
  windowClipSchema
} from "./pill/pill-display.ts";
export {
  type ClipToData,
  clipToDataSchema,
  moveByDataSchema,
  WindowMessage,
  type WindowProtocol
} from "./pill/pill-window.ts";

// Why switching to the camera failed: Windows' camera access is off for the app (the user declined its
// prompt, or turned it off in Settings), another app is using the camera, or it would not open otherwise
export const CameraProblem = {
  ACCESS_DENIED: "accessDenied",
  IN_USE: "inUse",
  UNAVAILABLE: "unavailable"
} as const;
export type CameraProblem = (typeof CameraProblem)[keyof typeof CameraProblem];

// The problem, and for one in use, the app using the camera when Windows says which
const cameraProblemSchema = z.object({
  kind: z.enum(CameraProblem),
  appName: z.string().nullable()
});
export type PillCameraProblem = z.infer<typeof cameraProblemSchema>;

export const GlowMode = {
  REST: "rest",
  BREATHE: "breathe",
  LEVEL: "level"
} as const;

export const EngineKind = {
  GOOGLE: "Google",
  API_KEY: "ApiKey"
} as const;

export type EngineKind = (typeof EngineKind)[keyof typeof EngineKind];

// The way Gemini Live is connected right now, one at a time: the connect card tags its row "In use"
export const ConnectionMethod = {
  SIGN_IN: "signIn",
  EXTENSION: "extension",
  API_KEY: "apiKey"
} as const;

export type ConnectionMethod = (typeof ConnectionMethod)[keyof typeof ConnectionMethod];

// The two ways a Google account is connected by; the key is the other engine
export type GoogleWay = typeof ConnectionMethod.SIGN_IN | typeof ConnectionMethod.EXTENSION;

export const LiveStatus = {
  CONNECTING: "Connecting…",
  LISTENING: "Listening",
  RECONNECTING: "Reconnecting…",
  RESUMING: "Resuming…",
  STOPPED: "Gemini Live stopped",
  NEEDS_SETUP: "Setup: connect Gemini"
} as const;

const lineSchema = z.object({
  id: z.string(),
  text: z.string(),
  isUser: z.boolean(),
  isNote: z.boolean()
});

const linkSchema = z.object({
  id: z.string(),
  title: z.string(),
  uri: z.url(),
  address: z.string(),
  // A search results page wears the search icon; any other page its site's icon, from `faviconUri`
  isSearch: z.boolean(),
  faviconUri: z.url()
});

// The Google account signed in with: its full name and picture (null when Google gave none)
export const googleAccountSchema = z.object({
  name: z.string(),
  pictureUri: z.url().nullable()
});
export type GoogleAccount = z.infer<typeof googleAccountSchema>;

export const namedSchema = z.object({
  id: z.string(),
  name: z.string()
});

// The voices Gemini offers, and the one in use
export const voiceChoicesSchema = z.object({
  voices: z.array(
    z.object({
      name: z.string(),
      description: z.string()
    })
  ),
  current: z.string().nullable()
});
export type VoiceChoices = z.infer<typeof voiceChoicesSchema>;

// The voice card: the choices (none while they load), the one it marks, the one whose sample is
// playing (from the press until it falls silent), and what went wrong, if anything
const voicePickerSchema = z.object({
  ...voiceChoicesSchema.shape,
  shown: z.string().nullable(),
  playing: z.string().nullable(),
  problem: z.string().nullable()
});
export type PillVoicePicker = z.infer<typeof voicePickerSchema>;

const updateSchema = z.object({
  readyVersion: z.string().nullable(),
  isAutoUpdateOn: z.boolean()
});

// The extension's setup while its steps show: the folder to load, and whether copying its path for
// "Load unpacked" comes first (a screen reader is on, so dragging is hard) or dragging it does
/** The extension step's folder while it is still being prepared: the step shows, the folder does not yet. */
export const PENDING_EXTENSION_FOLDER = "";

const extensionSetupSchema = z.object({
  folder: z.string(),
  isPathFirst: z.boolean()
});
export type ExtensionSetup = z.infer<typeof extensionSetupSchema>;

const glowSchema = z.object({
  mode: z.enum(GlowMode),
  level: z.number().min(0).max(1),
  isUser: z.boolean()
});

export const pillViewSchema = z.object({
  status: z.string(),
  statusDetail: z.string(),
  isMuted: z.boolean(),
  lines: z.array(lineSchema),
  links: z.array(linkSchema),
  displays: z.array(displaySchema),
  pillDisplay: z.string().nullable(),
  sharedDisplay: z.string().nullable(),
  isExtensionNeeded: z.boolean(),
  // No Chromium browser is installed, so the extension can't be added: only an API key gets Gemini going
  isChromiumMissing: z.boolean(),
  extensionSetup: extensionSetupSchema.nullable(),
  isKeyPromptShown: z.boolean(),
  // The key given is being checked with Gemini Live: the box waits for the answer
  isCheckingKey: z.boolean(),
  // Gemini Live took the key last checked
  isKeyAccepted: z.boolean(),
  // Why the key last given was not taken; null when there is nothing to say
  keyError: z.string().nullable(),
  // The Google sign-in window is open: the connect card shows its step until it closes or is left
  isSigningIn: z.boolean(),
  isSignInDone: z.boolean(),
  // The browser extension is linked to the app: its steps offer to continue to Gemini
  isExtensionLinked: z.boolean(),
  // The connect card was opened by the person, so it has a Back button
  canLeaveConnection: z.boolean(),
  // Who signed in with Google; null until someone has
  googleAccount: googleAccountSchema.nullable(),
  // Null while nothing is connected yet
  activeMethod: z.enum(ConnectionMethod).nullable(),
  engine: z.enum(EngineKind),
  microphones: z.array(namedSchema),
  microphoneId: z.string().nullable(),
  isCameraShared: z.boolean(),
  cameraProblem: cameraProblemSchema.nullable(),
  // Null while the voice card is closed
  voicePicker: voicePickerSchema.nullable(),
  update: updateSchema.nullable(),
  glow: glowSchema,
  isShown: z.boolean(),
  isFocusable: z.boolean()
});

export type PillView = z.infer<typeof pillViewSchema>;
export type PillLine = PillView["lines"][number];
export type PillLink = PillView["links"][number];

// A link that has no title of its own (Gemini gave only its URL) is titled by its short address
export function isUntitledLink(link: Pick<PillLink, "title" | "address">) {
  return link.title === link.address;
}
export type PillNamed = PillView["microphones"][number];
export type PillGlow = PillView["glow"];

export const REST_GLOW: PillGlow = {
  mode: GlowMode.REST,
  level: 0,
  isUser: false
};

// Gemini's page owns the audio, so there are no levels: breathe instead
export const BREATHING_GLOW: PillGlow = {
  mode: GlowMode.BREATHE,
  level: 0,
  isUser: false
};

// The view before the host sends one; tests and mock scenarios build theirs on it
export const EMPTY_PILL_VIEW: PillView = {
  status: "",
  statusDetail: "",
  isMuted: false,
  lines: [],
  links: [],
  displays: [],
  pillDisplay: null,
  sharedDisplay: null,
  isExtensionNeeded: false,
  isChromiumMissing: false,
  extensionSetup: null,
  isKeyPromptShown: false,
  isCheckingKey: false,
  isKeyAccepted: false,
  keyError: null,
  isSigningIn: false,
  isSignInDone: false,
  isExtensionLinked: false,
  canLeaveConnection: false,
  googleAccount: null,
  activeMethod: null,
  engine: EngineKind.GOOGLE,
  microphones: [],
  microphoneId: null,
  isCameraShared: false,
  cameraProblem: null,
  voicePicker: null,
  update: null,
  glow: REST_GLOW,
  isShown: false,
  isFocusable: false
};
// Shows only `region` of a window and takes clicks only there (windowClipSchema)
export const windowClipperSchema = z.function({
  input: [
    z.object({
      hwnd: z.bigint(),
      region: windowClipSchema
    })
  ],
  output: z.void()
});
export type WindowClipper = z.infer<typeof windowClipperSchema>;

export function previewFramesPerSecond({ displays, pillDisplay }: Pick<PillView, "displays" | "pillDisplay">) {
  const own = displays.find(display => display.id === pillDisplay);
  return own?.refreshRateHertz ?? DEFAULT_REFRESH_RATE_HERTZ;
}

export const PillActionKind = {
  MUTE: "mute",
  END: "end",
  SHARE: "share",
  SET_MICROPHONE: "setMicrophone",
  REFRESH_MICROPHONES: "refreshMicrophones",
  SET_CAMERA: "setCamera",
  SET_ENGINE: "setEngine",
  ASK_FOR_KEY: "askForKey",
  SUBMIT_KEY: "submitKey",
  CHECK_KEY: "checkKey",
  CANCEL_KEY: "cancelKey",
  CONNECT_EXTENSION: "connectExtension",
  OPEN_EXTENSION_STEPS: "openExtensionSteps",
  CLOSE_EXTENSION_STEPS: "closeExtensionSteps",
  OPEN_SIGN_IN_STEPS: "openSignInSteps",
  SIGN_IN_GOOGLE: "signInGoogle",
  CONTINUE_WITH_GOOGLE: "continueWithGoogle",
  CONTINUE_WITH_EXTENSION: "continueWithExtension",
  CANCEL_SIGN_IN: "cancelSignIn",
  DISCONNECT_GOOGLE: "disconnectGoogle",
  OPEN_CONNECTION: "openConnection",
  OPEN_VOICES: "openVoices",
  SELECT_VOICE: "selectVoice",
  PREVIEW_VOICE: "previewVoice",
  USE_VOICE: "useVoice",
  CLOSE_VOICES: "closeVoices",
  OPEN_LOG_FOLDER: "openLogFolder",
  CLOSE_CONNECTION: "closeConnection",
  OPEN_CAMERA_SETTINGS: "openCameraSettings",
  CLOSE_CAMERA_PROBLEM: "closeCameraProblem",
  OPEN_LINK: "openLink",
  COPY_TEXT: "copyText",
  UPDATE: "update",
  CHECK_FOR_UPDATES: "checkForUpdates",
  SET_AUTO_UPDATE: "setAutoUpdate",
  QUIT: "quit",
  SET_FOCUSABLE: "setFocusable",
  MOVE_BY: "moveBy",
  CLIP_TO: "clipTo"
} as const;

// The actions back to the controller, one variant per kind, each answered with nothing or an error.
export const pillActionSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal(PillActionKind.MUTE) }),
  z.object({ kind: z.literal(PillActionKind.END) }),
  z.object({
    kind: z.literal(PillActionKind.SHARE),
    displayId: z.string()
  }),
  z.object({
    kind: z.literal(PillActionKind.SET_MICROPHONE),
    microphoneId: z.string().nullable()
  }),
  z.object({ kind: z.literal(PillActionKind.REFRESH_MICROPHONES) }),
  z.object({
    kind: z.literal(PillActionKind.SET_CAMERA),
    isOn: z.boolean()
  }),
  z.object({
    kind: z.literal(PillActionKind.SET_ENGINE),
    engine: z.enum(EngineKind)
  }),
  z.object({ kind: z.literal(PillActionKind.ASK_FOR_KEY) }),
  z.object({
    kind: z.literal(PillActionKind.SUBMIT_KEY),
    key: z.string().trim().min(1)
  }),
  // The key as typed so far, checked without a press of Done; an empty one clears the answer
  z.object({
    kind: z.literal(PillActionKind.CHECK_KEY),
    key: z.string()
  }),
  z.object({ kind: z.literal(PillActionKind.CANCEL_KEY) }),
  z.object({ kind: z.literal(PillActionKind.CONNECT_EXTENSION) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_EXTENSION_STEPS) }),
  z.object({ kind: z.literal(PillActionKind.CLOSE_EXTENSION_STEPS) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_SIGN_IN_STEPS) }),
  z.object({ kind: z.literal(PillActionKind.SIGN_IN_GOOGLE) }),
  z.object({ kind: z.literal(PillActionKind.CONTINUE_WITH_GOOGLE) }),
  z.object({ kind: z.literal(PillActionKind.CONTINUE_WITH_EXTENSION) }),
  z.object({ kind: z.literal(PillActionKind.CANCEL_SIGN_IN) }),
  z.object({ kind: z.literal(PillActionKind.DISCONNECT_GOOGLE) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_CONNECTION) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_VOICES) }),
  z.object({
    kind: z.literal(PillActionKind.SELECT_VOICE),
    voice: z.string()
  }),
  z.object({
    kind: z.literal(PillActionKind.PREVIEW_VOICE),
    voice: z.string()
  }),
  z.object({
    kind: z.literal(PillActionKind.USE_VOICE),
    voice: z.string()
  }),
  z.object({ kind: z.literal(PillActionKind.CLOSE_VOICES) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_LOG_FOLDER) }),
  z.object({ kind: z.literal(PillActionKind.CLOSE_CONNECTION) }),
  z.object({ kind: z.literal(PillActionKind.OPEN_CAMERA_SETTINGS) }),
  z.object({ kind: z.literal(PillActionKind.CLOSE_CAMERA_PROBLEM) }),
  z.object({
    kind: z.literal(PillActionKind.OPEN_LINK),
    uri: z.url()
  }),
  z.object({
    kind: z.literal(PillActionKind.COPY_TEXT),
    text: z.string()
  }),
  z.object({ kind: z.literal(PillActionKind.UPDATE) }),
  z.object({ kind: z.literal(PillActionKind.CHECK_FOR_UPDATES) }),
  z.object({
    kind: z.literal(PillActionKind.SET_AUTO_UPDATE),
    isOn: z.boolean()
  }),
  z.object({ kind: z.literal(PillActionKind.QUIT) }),
  z.object({
    kind: z.literal(PillActionKind.SET_FOCUSABLE),
    isFocusable: z.boolean()
  }),
  z.object({
    kind: z.literal(PillActionKind.MOVE_BY),
    dx: z.number(),
    dy: z.number()
  }),
  // The part of the window that is shown and takes clicks (windowClipSchema). The folded orb clips the
  // window to itself, so the window never has to resize (a resize blanks it for a frame) and the space
  // beside the orb takes no clicks.
  z.object({
    kind: z.literal(PillActionKind.CLIP_TO),
    region: windowClipSchema
  })
]);

export type PillAction = z.infer<typeof pillActionSchema>;

// The name of the view in `hostState({ name })` and in the snapshot frame
export const VIEW_NAME = "view";
