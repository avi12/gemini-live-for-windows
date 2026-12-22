import { pageTextSchema } from "./glic-payload.ts";
import { z } from "./zod.ts";

export const NATIVE_HOST_NAME = "com.avi12.gemini_live";

export const EXTENSION_ORIGIN = "chrome-extension://bejbkccodipbnbjeagmihnhnfadnjgeh";

export const LinkMessage = {
  HELLO: "hello",
  QUERY: "query",
  REFRESH: "refresh",
  PING: "ping",
  COOKIES: "cookies",
  // The app put a new build in the extension's folder: reload now if it differs from the running one
  CHECK_UPDATE: "checkUpdate",
  // Extension to app, right after Hello: which install this is and when the user last added it; the
  // answer is an InstanceVerdict
  INSTANCE: "instance",
  // App to extension: the user added the extension to another browser since; this one turns itself off
  RETIRE: "retire",
  // App to extension: the text the active tab of the browser's last focused window shows now; the
  // answer is an ActiveTabText, or null when the tab cannot be read (a browser page, the store)
  PAGE_TEXT: "pageText",
  // App to extension, in a dev run: take these rebuilt files live with no reload (winui-svelte's swap
  // message, which the extension hands its service worker's shell); the answer is what the swap did
  DEV_SWAP: "devSwap",
  // App to extension, in a dev run: reload now, for a change Chrome takes only when the extension
  // loads (its manifest, its service worker)
  DEV_RELOAD: "devReload"
} as const;
export type LinkMessage = (typeof LinkMessage)[keyof typeof LinkMessage];

// What the app makes of an announced install: go on serving the session, or turn itself off
export const InstanceVerdict = {
  SERVE: "serve",
  RETIRE: "retire"
} as const;
export type InstanceVerdict = (typeof InstanceVerdict)[keyof typeof InstanceVerdict];

// One install of the extension in one browser profile: a random id it keeps, and when the user last
// added (or re-added) it there, null when they never have since it started telling
export const extensionInstanceSchema = z.object({
  id: z.string().min(1),
  claimedAt: z.number().nullable()
});
export type ExtensionInstance = z.infer<typeof extensionInstanceSchema>;

export const NativeMessage = { LINK: "link" } as const;
export type NativeMessage = (typeof NativeMessage)[keyof typeof NativeMessage];

const browserCookieSchema = z.object({
  name: z.string(),
  value: z.string(),
  domain: z.string(),
  path: z.string(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
  sameSite: z.string().nullish(),
  expirationDate: z.number().nullish()
});

export type BrowserCookie = z.infer<typeof browserCookieSchema>;

export const browserCookiesSchema = z.array(browserCookieSchema);

export const linkInfoSchema = z.object({
  port: z.number().int().positive(),
  token: z.string().min(1)
});

export type LinkInfo = z.infer<typeof linkInfoSchema>;

// The active tab's text, and whether its browser window has the focus: the app hands it to Gemini
// only while that window is the one in front
export const activeTabTextSchema = z.object({
  ...pageTextSchema.shape,
  isFocused: z.boolean()
});
export type ActiveTabText = z.infer<typeof activeTabTextSchema>;

// winui-svelte's swap message as it crosses the link: the files a dev build changed, relative to the
// extension's folder; the extension's shell checks the type itself
export const devSwapRequestSchema = z.object({
  type: z.string(),
  files: z.array(z.string())
});
export type DevSwapRequest = z.infer<typeof devSwapRequestSchema>;

export interface LinkProtocolMap {
  [LinkMessage.HELLO](token: string): void;
  [LinkMessage.QUERY](): unknown;
  [LinkMessage.REFRESH](): void;
  [LinkMessage.PING](): void;
  [LinkMessage.COOKIES](cookies: unknown): void;
  [LinkMessage.CHECK_UPDATE](): void;
  [LinkMessage.INSTANCE](instance: ExtensionInstance): InstanceVerdict;
  [LinkMessage.RETIRE](): void;
  [LinkMessage.PAGE_TEXT](): ActiveTabText | null;
  [LinkMessage.DEV_SWAP](request: DevSwapRequest): unknown;
  [LinkMessage.DEV_RELOAD](): void;
}

export interface NativeProtocolMap {
  [NativeMessage.LINK](): LinkInfo | null;
}
