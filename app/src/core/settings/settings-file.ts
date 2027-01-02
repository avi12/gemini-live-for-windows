import { EngineKind, googleAccountSchema } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

const DEFAULT_MODEL = "gemini-3.8-live";
const DEFAULT_VOICE = "Kore";
const INDENT = 2;

// The file the C# app wrote and still reads: PascalCase keys, string enums, nulls for unset
const FILE_KEY = {
  ENGINE: "Engine",
  MODEL: "Model",
  VOICE: "Voice",
  PUBLIC_VOICE: "PublicVoice",
  ACCOUNT_VOICE: "AccountVoice",
  PROTECTED_API_KEY: "ProtectedApiKey",
  MICROPHONE_ID: "MicrophoneId",
  SPEAKER_ID: "SpeakerId",
  CHECK_FOR_UPDATES: "CheckForUpdates",
  GOOGLE_ACCOUNT: "GoogleAccount",
  SETTINGS_VERSION: "SettingsVersion"
} as const;

// 1: Live starts with no account. A file written before that has no version, and its "Google" may be a
// choice or only the default of the time; `loadAtStart` tells them apart. Keys no longer read (an old
// "GoogleWay") are ignored, and drop out on the next save.
const SETTINGS_VERSION = 1;

// .NET's JsonStringEnumConverter reads names in any casing
function canonicalEngine(value: unknown) {
  const isText = typeof value === "string";
  if (!isText) {
    return value;
  }

  const lowered = value.toLowerCase();
  return Object.values(EngineKind).find(kind => kind.toLowerCase() === lowered) ?? value;
}

const engineSchema = z.preprocess(canonicalEngine, z.enum(EngineKind));

export const settingsFileSchema = z
  .object({
    [FILE_KEY.ENGINE]: engineSchema.default(EngineKind.ANONYMOUS),
    [FILE_KEY.SETTINGS_VERSION]: z.number().int().default(0),
    [FILE_KEY.MODEL]: z.string().default(DEFAULT_MODEL),
    [FILE_KEY.VOICE]: z.string().default(DEFAULT_VOICE),
    // The voice chosen, by its id on Gemini's list; null is the one Live speaks in itself
    [FILE_KEY.PUBLIC_VOICE]: z
      .string()
      .nullish()
      .transform(value => value ?? null),
    // A voice only the Google account has, set aside while Live is not on the account
    [FILE_KEY.ACCOUNT_VOICE]: z
      .string()
      .nullish()
      .transform(value => value ?? null),
    [FILE_KEY.PROTECTED_API_KEY]: z
      .string()
      .nullish()
      .transform(value => value ?? null),
    [FILE_KEY.MICROPHONE_ID]: z
      .string()
      .nullish()
      .transform(value => value ?? null),
    [FILE_KEY.SPEAKER_ID]: z
      .string()
      .nullish()
      .transform(value => value ?? null),
    [FILE_KEY.CHECK_FOR_UPDATES]: z.boolean().default(true),
    // Who signed in with Google, kept to show on the connect card
    [FILE_KEY.GOOGLE_ACCOUNT]: googleAccountSchema.nullish().transform(value => value ?? null)
  })
  .transform(file => ({
    isFromOlderVersion: file[FILE_KEY.SETTINGS_VERSION] < SETTINGS_VERSION,
    settings: {
      engine: file[FILE_KEY.ENGINE],
      model: file[FILE_KEY.MODEL],
      voice: file[FILE_KEY.VOICE],
      publicVoice: file[FILE_KEY.PUBLIC_VOICE],
      accountVoice: file[FILE_KEY.ACCOUNT_VOICE],
      protectedApiKey: file[FILE_KEY.PROTECTED_API_KEY],
      microphoneId: file[FILE_KEY.MICROPHONE_ID],
      speakerId: file[FILE_KEY.SPEAKER_ID],
      checkForUpdates: file[FILE_KEY.CHECK_FOR_UPDATES],
      googleAccount: file[FILE_KEY.GOOGLE_ACCOUNT]
    }
  }));

export type Settings = z.infer<typeof settingsFileSchema>["settings"];

// Nothing to carry over from, so never counted as an older version's
export function defaultSettingsFile() {
  return {
    isFromOlderVersion: false,
    settings: settingsFileSchema.parse({}).settings
  };
}

export function serializeSettings(settings: Settings) {
  return JSON.stringify(
    {
      [FILE_KEY.ENGINE]: settings.engine,
      [FILE_KEY.MODEL]: settings.model,
      [FILE_KEY.VOICE]: settings.voice,
      [FILE_KEY.PUBLIC_VOICE]: settings.publicVoice,
      [FILE_KEY.ACCOUNT_VOICE]: settings.accountVoice,
      [FILE_KEY.PROTECTED_API_KEY]: settings.protectedApiKey,
      [FILE_KEY.MICROPHONE_ID]: settings.microphoneId,
      [FILE_KEY.SPEAKER_ID]: settings.speakerId,
      [FILE_KEY.CHECK_FOR_UPDATES]: settings.checkForUpdates,
      [FILE_KEY.GOOGLE_ACCOUNT]: settings.googleAccount,
      [FILE_KEY.SETTINGS_VERSION]: SETTINGS_VERSION
    },
    null,
    INDENT
  );
}
