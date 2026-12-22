import type { ClipToData, GoogleAccount, GoogleWay, PillNamed, VoiceChoices } from "@gemini-live/protocol/view";

import type { EngineKind, LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { PeripheralKind } from "@/contracts/peripheral.ts";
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
  readonly hasApiKey: boolean;
  readonly isAutoUpdateOn: boolean;
  // The Google way last chosen: signing in inside the app, or the extension
  readonly googleWay: GoogleWay;
  setEngine(kind: EngineKind): Promise<void>;
  setGoogleWay(way: GoogleWay): Promise<void>;
  // Who signed in with Google, kept so the connect card can show them
  readonly googleAccount: GoogleAccount | null;
  setGoogleAccount(account: GoogleAccount | null): Promise<void>;
  setMicrophoneId(id: string | null): Promise<void>;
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
  // Puts the extension in its folder, and opens the browser's extensions page unless told not to;
  // resolves to the folder to load
  beginExtensionSetup(options: { isPageOpened: boolean }): Promise<string>;
  // Opens the in-app WebView2 Google sign-in window
  signIn(): Promise<void>;
  // Forgets the Google session the app holds
  signOut(): Promise<void>;
  // Which Google way is chosen: the extension's session is taken only while it is the one
  setGoogleWay(way: GoogleWay): void;
  // Called when the sign-in window finishes: who signed in, or null when Google did not say
  onSignedIn(listener: (account: GoogleAccount | null) => void): () => void;
  // Whether the browser extension is linked to the app: the only thing that makes it a way in use
  onExtensionLinkChanged(listener: (isLinked: boolean) => void): () => void;
  isExtensionLinked(): Promise<boolean>;
}

// Microphones, speakers and cameras being plugged in or out, for as long as the app runs
interface PeripheralsPort {
  onChanged(listener: (kind: PeripheralKind) => void): () => void;
}

// Whether a Chromium browser to add the extension to is installed: told at once, then on each install or
// uninstall
interface ChromiumPort {
  onChanged(listener: (isInstalled: boolean) => void): () => void;
}

// Windows' camera privacy switch for the app, the Settings page that changes it, and the apps using the
// camera now
interface CameraAccessPort {
  isDenied(): boolean;
  openSettings(): void;
  usersNow(): Promise<string[]>;
}

// Whether a screen reader (Narrator, NVDA, JAWS...) tells Windows it is running, and when that changes
interface ScreenReaderPort {
  isOn(): boolean;
  onChanged(listener: () => void): () => void;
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
  list(): Promise<VoiceChoices>;
  preview(voice: string): Promise<unknown>;
  use(voice: string): Promise<unknown>;
  close(): Promise<unknown>;
}

export interface MicrophonesPort {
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
  settle(): Promise<void>;
  restore(): void;
}

export interface PillWindowPort {
  bringToFront(): void;
  restorePreviousApp(): void;
  moveBy(options: MoveByOptions): void;
  clipTo(data: ClipToData): void;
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
  microphones: MicrophonesPort;
  voices: VoicesPort;
  shareBorder: ShareBorderPort;
  previousApp: PreviousAppPort;
  window: PillWindowPort;
  updates: UpdatesPort;
  screenReader: ScreenReaderPort;
  peripherals: PeripheralsPort;
  cameraAccess: CameraAccessPort;
  chromium: ChromiumPort;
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
