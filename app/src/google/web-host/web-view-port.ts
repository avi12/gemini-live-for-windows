import type { BrowserCookie } from "@gemini-live/protocol/link";

// The part of a live WebView2 (a CoreWebView2 in its own window) the generic host uses, as plain
// shapes. winui-web-view.ts implements it over the generated bindings; the tests implement it with
// a fake, so everything above this file runs without a window.

export const ProcessFailureKind = {
  BROWSER_EXITED: "browserExited",
  OTHER: "other"
} as const;
export type ProcessFailureKind = (typeof ProcessFailureKind)[keyof typeof ProcessFailureKind];

export const PermissionKind = {
  MICROPHONE: "microphone",
  CAMERA: "camera",
  OTHER: "other"
} as const;

interface CallDevToolsRequest {
  method: string;
  params: object;
}

export interface BlockRequestsOptions {
  readonly filter: string;
  // When absent, every matching request is blocked; when provided, only while it returns true
  readonly shouldBlock?: () => boolean;
}

export type PermissionKind = (typeof PermissionKind)[keyof typeof PermissionKind];

export const PermissionDecision = {
  ALLOW: "allow",
  DENY: "deny",
  DEFAULT: "default"
} as const;
export type PermissionDecision = (typeof PermissionDecision)[keyof typeof PermissionDecision];

export interface WebViewCore {
  readonly source: string;
  navigate(url: string): void;
  reload(): void;
  postMessage(json: string): void;
  onMessage(listener: (json: string) => void): void;
  onProcessFailed(listener: (kind: ProcessFailureKind) => void): void;
  onPermission(decide: (kind: PermissionKind) => PermissionDecision): void;
  onNavigation(isAllowed: (uri: string) => boolean): void;
  // Sets the script every new document runs at its start, replacing the one set before
  injectScript(code: string): Promise<void>;
  // Runs a script in the document loaded now
  runScript(code: string): Promise<void>;
  // Answers every request matching the filter with an empty 204 while shouldBlock allows it
  blockRequests(options: BlockRequestsOptions): void;
  setCookies(cookies: readonly BrowserCookie[]): void;
  // Reads Google auth cookies currently held by this WebView2 profile; absent on fakes that don't seed any
  readGoogleCookies?: () => Promise<readonly BrowserCookie[]>;
  // A DevTools protocol call; its result is not needed by any caller
  callDevTools(request: CallDevToolsRequest): Promise<void>;
}

export interface WebViewOptions {
  readonly isDebugging: boolean;
}

// Builds the window and control for one host. Every create() replaces the previous control, which
// a crashed browser process leaves unusable.
export interface WebViewFactory {
  create(options: WebViewOptions): Promise<WebViewCore>;
}
