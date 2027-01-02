import { GOOGLE_COOKIE_URLS } from "@gemini-live/protocol/google-session";
import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import { z } from "@gemini-live/protocol/zod";
import { CookieSameSite, getCookies } from "winui-svelte/messaging/web-view2";

import type { Logger } from "@/google/ports.ts";
import { googleAuthCookies, NO_RESTRICTION, SameSite } from "@/google/session/cookies.ts";

const SAME_SITE_TO_EXTENSION = {
  [CookieSameSite.NONE]: NO_RESTRICTION,
  [CookieSameSite.STRICT]: SameSite.STRICT,
  [CookieSameSite.LAX]: SameSite.LAX
} as const satisfies Record<CookieSameSite, string>;

// A cookie as WebView2 reports it, checked and reshaped into the BrowserCookie the session file keeps
const webViewCookieSchema = z
  .object({
    name: z.string().min(1),
    value: z.string(),
    domain: z.string().min(1),
    path: z.string(),
    isSecure: z.boolean(),
    isHttpOnly: z.boolean(),
    sameSite: z.enum(CookieSameSite),
    expires: z.number().optional()
  })
  .transform(
    cookie =>
      ({
        name: cookie.name,
        value: cookie.value,
        domain: cookie.domain,
        path: cookie.path,
        secure: cookie.isSecure,
        httpOnly: cookie.isHttpOnly,
        sameSite: SAME_SITE_TO_EXTENSION[cookie.sameSite],
        expirationDate: cookie.expires ?? null
      }) satisfies BrowserCookie
  );

// Keeps the cookies that pass the schema and counts the rest, which are dropped, never thrown on
export function parseWebViewCookies(raw: readonly unknown[]) {
  const cookies: BrowserCookie[] = [];
  for (const item of raw) {
    const result = webViewCookieSchema.safeParse(item);
    if (result.success) {
      cookies.push(result.data);
    }
  }

  return {
    cookies,
    droppedCount: raw.length - cookies.length
  };
}

type CookieControl = Parameters<typeof getCookies>[0]["control"];

// Reads every Google auth cookie currently held in a WebView2 profile
export async function readGoogleCookies({ control, log }: { control: CookieControl; log: Logger }) {
  const batches = await Promise.all(
    GOOGLE_COOKIE_URLS.map(uri =>
      getCookies({
        control,
        uri
      })
    )
  );
  const { cookies, droppedCount } = parseWebViewCookies(batches.flat());
  if (droppedCount > 0) {
    log.write(`google sign-in: dropped ${droppedCount} malformed cookies`);
  }

  return googleAuthCookies(cookies);
}
