// The Google session the app reads: which cookies belong to it, where the browser sends them, and
// the endpoint that rotates them.
import { z } from "./zod.ts";

/** google.com and everything under it */
export const GOOGLE_COOKIE_DOMAIN = "google.com";

// Everything the browser would send to these pages. A domain query can miss cookies the browser
// still sends (the non-Secure SID, HSID and APISID in particular), which signs the app out.
export const GOOGLE_COOKIE_URLS = [
  "https://gemini.google.com/",
  "https://accounts.google.com/",
  "https://www.google.com/",
  "http://www.google.com/"
] as const;

export const ROTATE_COOKIES_URL = "https://accounts.google.com/RotateCookies";

export function isGoogleCookie({ domain }: { domain: string }) {
  // google.com itself or a subdomain (".google.com", "accounts.google.com"), never "notgoogle.com"
  const host = domain.replace(/^\./, "").toLowerCase();
  return host === GOOGLE_COOKIE_DOMAIN || host.endsWith(`.${GOOGLE_COOKIE_DOMAIN}`);
}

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
