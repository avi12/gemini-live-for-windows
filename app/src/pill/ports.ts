import type { GoogleAccount, PillNamed, VoiceChoices } from "@gemini-live/protocol/view";

import type { EngineKind, LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { PeripheralKind } from "@/contracts/peripheral.ts";
import type { Tone } from "@/contracts/tone.ts";
import type { UpdateCheck } from "@/core/updates/update-checker.ts";
import type { KeyCheck } from "@/live/api/check-api-key.ts";

// What the pill controller needs from the rest of the app, as the small interfaces it is tested
// with: CORE, LIVE, GOOGLE, MEDIA and OVERLAYS satisfy these, and nothing here imports them.

interface CreateOptions {
  kind: EngineKind;
  monitor: Monitor;
}

export interface SettingsPort {
  readonly engine: EngineKind;
  readonly microphoneId: string | null;
  readonly speakerId: string | null;
  readonly hasApiKey: boolean;
  readonly isAutoUpdateOn: boolean;
  setEngine(kind: EngineKind): Promise<void>;
  // Who signed in with Google, kept so the connect card can show them
  readonly googleAccount: GoogleAccount | null;
  setGoogleAccount(account: GoogleAccount | null): Promise<void>;
  setMicrophoneId(id: string | null): Promise<void>;
  setSpeakerId(id: string | null): Promise<void>;
  setApiKey(key: string): Promise<void>;
  // Asks Gemini Live whether it takes this key; never rejects, a failure is the answer
  checkApiKey(key: string): Promise<KeyCheck>;
  setAutoUpdate(isOn: boolean): Promise<void>;
}

export interface EnginesPort {
  create(options: CreateOptions): LiveEngine;
}

interface ReconcileOptions {
  all: readonly Monitor[];
  display: Monitor;
}

export interface GooglePort {
  // Opens the in-app WebView2 Google sign-in window
  signIn(): Promise<void>;
  // Closes that window, if it is open
  cancelSignIn(): Promise<void>;
  // Asks Google whether it still takes the sign-in saved here; throws when it can't be asked
  isSignedIn(): Promise<boolean>;
  // Forgets the Google session the app holds, and what its sign-in window keeps
  signOut(): Promise<void>;
  // Forgets the session alone, which Google has ended. A sign-in window that is up stays
  forgetSession(): Promise<void>;
  // Called when the sign-in window finishes: who signed in, or null when Google did not say
  onSignedIn(listener: (account: GoogleAccount | null) => void): () => void;
  // Called when that window closes with nobody signed in
  onSignInClosed(listener: () => void): () => void;
}

// Microphones, speakers and cameras being plugged in or out, for as long as the app runs
interface PeripheralsPort {
  onChanged(listener: (kind: PeripheralKind) => void): () => void;
}

// Windows' camera privacy switch for the app, the Settings page that changes it, and the apps using the
// camera now
interface CameraAccessPort {
  isDenied(): boolean;
  openSettings(): void;
  usersNow(): Promise<string[]>;
}

export interface DisplaysPort {
  all(): readonly Monitor[];
  active(): Monitor;
  // The current version of `display` in `all`, or the active display when it was unplugged
  reconcile(options: ReconcileOptions): Monitor;
  onChanged(listener: () => void): () => void;
}

// Gemini's own voice picker: list() opens it, preview() plays a sample, use() keeps a voice
export interface VoicesPort {
  // The voices last heard of, and whether that was long enough ago to ask again
  list(options: { isOnAccount: boolean }): Promise<{
    choices: VoiceChoices;
    isOutdated: boolean;
  }>;
  // Asks Google again; undefined when the answer is no longer for the list on the card
  refetch(): Promise<VoiceChoices | undefined>;
  preview(voice: string): Promise<unknown>;
  use(voice: string): Promise<unknown>;
  close(): Promise<unknown>;
}

// The microphones, or the speakers, Windows has; a choice reaches the running conversation too
export interface AudioDevicesPort {
  list(): Promise<readonly PillNamed[]>;
  select(id: string | null): void;
}

// The frame round the display Gemini sees
interface ShareBorderPort {
  cover(monitor: Monitor): void;
  hideBorder(): void;
}

interface MoveByOptions {
  deltaX: number;
  deltaY: number;
}

export interface PreviousAppPort {
  // Once Windows has handed the foreground over, and only if it is still wanted by then
  settle(options: { isWanted: () => boolean }): Promise<void>;
  restore(): void;
}

export interface PillWindowPort {
  bringToFront(): void;
  restorePreviousApp(): void;
  moveBy(options: MoveByOptions): void;
}

export interface UpdatesPort {
  // The running package's version, or undefined when run unpackaged
  readonly installed: string | undefined;
  readonly ready: { readonly version: string } | undefined;
  check(options: { isManual: boolean }): Promise<UpdateCheck>;
  install(): boolean;
  onReadyChanged(listener: () => void): () => void;
  watch(): () => void;
}

export interface PillDeps {
  settings: SettingsPort;
  engines: EnginesPort;
  google: GooglePort;
  displays: DisplaysPort;
  microphones: AudioDevicesPort;
  speakers: AudioDevicesPort;
  voices: VoicesPort;
  shareBorder: ShareBorderPort;
  previousApp: PreviousAppPort;
  window: PillWindowPort;
  updates: UpdatesPort;
  peripherals: PeripheralsPort;
  cameraAccess: CameraAccessPort;
  // Starts the tone and returns; one that cannot be played is only logged
  playTone(tone: Tone): void;
  openExternal(uri: string): void;
  // Shows the folder of log.txt in Explorer
  openLogFolder(): void;
  // A web page's own title, read from the page; undefined when it cannot be had
  pageTitle(uri: string): Promise<string | undefined>;
  // Puts text on the clipboard; the pill's own window cannot, as it never takes focus
  copyText(text: string): Promise<void>;
  quit(): void;
  log: (message: string) => void;
  delay(milliseconds: number): Promise<void>;
}
