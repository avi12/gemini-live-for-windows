import { browserCookiesSchema } from "@gemini-live/protocol/google-session";
import { googleAccountSchema } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";
import type { ProtocolWithReturn } from "winui-svelte/messaging";

// The sign-in window is a WinUI window, so it lives on the UI worker; everything else of the Google
// account is web requests from the main thread, which reaches the window over this link.
export const GoogleMessage = {
  // Main thread to the UI worker
  SIGN_IN: "google/signIn",
  CANCEL: "google/cancel",
  FORGET_BROWSER: "google/forgetBrowser",
  // UI worker to the main thread
  SIGNED_IN: "google/signedIn",
  WINDOW_CLOSED: "google/windowClosed"
} as const;

// A link carries JSON, which has no undefined: what a cookie does not say is null
const sentCookieSchema = browserCookiesSchema.element.extend({
  sameSite: z.string().nullable(),
  expirationDate: z.number().nullable()
});

// Sent when the sign-in window finishes: the sign-in it made, and whose, or null when Google did not say
export const signedInSchema = z.object({
  cookies: z.array(sentCookieSchema),
  account: googleAccountSchema.nullable()
});
export type SignedIn = z.infer<typeof signedInSchema>;

export interface GoogleProtocol {
  [GoogleMessage.SIGN_IN]: ProtocolWithReturn<void, void>;
  // Closes the window, if it is open: nobody waits for the sign-in any more
  [GoogleMessage.CANCEL]: ProtocolWithReturn<void, void>;
  // Deletes what the sign-in window's browser keeps, its own sign-in included
  [GoogleMessage.FORGET_BROWSER]: ProtocolWithReturn<void, void>;
  [GoogleMessage.SIGNED_IN]: ProtocolWithReturn<SignedIn, void>;
  // The window is gone, and nobody signed in
  [GoogleMessage.WINDOW_CLOSED]: ProtocolWithReturn<void, void>;
}
