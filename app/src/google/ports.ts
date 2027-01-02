import type { ScreenView } from "@gemini-live/protocol/screen-view";

import type { Monitor } from "@/contracts/monitor.ts";

// What the Google engine needs from the rest of the app, as small interfaces: MEDIA, CORE and the
// shell provide the real ones, the tests hand in fakes.

export interface Logger {
  write(message: string): void;
}

interface JpegFrame {
  readonly jpeg: Uint8Array;
}

export interface WebcamPort {
  grab(): JpegFrame | undefined;
  dispose(): Promise<void>;
}

export interface MediaPort {
  readScreenText(monitor: Monitor): Promise<ScreenView | undefined>;
  openWebcam(): Promise<WebcamPort>;
}

// DPAPI-style sealing of bytes for the current user (CORE's secrets)
export interface SecretSealer {
  seal(plain: Uint8Array): Promise<Uint8Array>;
  unseal(sealed: Uint8Array): Promise<Uint8Array>;
}
