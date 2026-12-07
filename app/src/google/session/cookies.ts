import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";

import { type BrowserCookie, browserCookiesSchema } from "@gemini-live/protocol/link";

import type { Logger, SecretSealer } from "@/google/ports.ts";
import { isMissingFileError } from "@/lib/error-guards.ts";
import { errorMessage } from "@/lib/error-message.ts";

const GOOGLE_COOKIE_DOMAIN = "google.com";

// The Google login/session family; the rest of a jar is analytics noise
const AUTH_COOKIE_PREFIXES = ["__Secure-", "__Host-"];
const AUTH_COOKIE_NAMES = new Set([
  "SID",
  "HSID",
  "SSID",
  "APISID",
  "SAPISID",
  "LSID",
  "OSID",
  "NID",
  "SIDCC",
  "ACCOUNT_CHOOSER",
  "LSOLH",
  "GAPS"
]);
const SESSION_COOKIE_NAMES = new Set(["SID", "__Secure-1PSID"]);

export const SameSite = {
  STRICT: "strict",
  LAX: "lax",
  NONE: "none"
} as const;

// The extension API's spelling of an explicit SameSite=None
export const NO_RESTRICTION = "no_restriction";

export function isGoogleCookie(cookie: Pick<BrowserCookie, "domain">) {
  // google.com itself or a subdomain (".google.com", "accounts.google.com"), never "notgoogle.com"
  const domain = cookie.domain.replace(/^\./, "").toLowerCase();
  return domain === GOOGLE_COOKIE_DOMAIN || domain.endsWith(`.${GOOGLE_COOKIE_DOMAIN}`);
}

export function isAuthCookie(name: string) {
  const hasAuthPrefix = AUTH_COOKIE_PREFIXES.some(prefix => name.startsWith(prefix));
  return hasAuthPrefix || AUTH_COOKIE_NAMES.has(name);
}

export function authCookies(cookies: readonly BrowserCookie[]) {
  return cookies.filter(cookie => isAuthCookie(cookie.name));
}

// Unique Google auth cookies across multiple URL queries (same domain/path/name keeps the latest)
export function googleAuthCookies(cookies: readonly BrowserCookie[]) {
  const unique = new Map<string, BrowserCookie>();
  for (const cookie of cookies) {
    if (isGoogleCookie(cookie) && isAuthCookie(cookie.name)) {
      unique.set(`${cookie.domain}|${cookie.path}|${cookie.name}`, cookie);
    }
  }

  return [...unique.values()];
}

// True when the jar has a Google login at all
export function hasSession(cookies: readonly BrowserCookie[]) {
  return cookies.some(cookie => SESSION_COOKIE_NAMES.has(cookie.name));
}

// The same cookies give the same text, in whatever order they arrived
function canonicalText(cookies: readonly BrowserCookie[]) {
  return cookies
    .map(cookie => `${cookie.domain}|${cookie.name}|${cookie.value}`)
    .toSorted()
    .join("\n");
}

// Stable fingerprint, to skip re-injecting an unchanged session
export function fingerprint(cookies: readonly BrowserCookie[]) {
  return createHash("sha256").update(canonicalText(cookies)).digest("hex");
}

// Identifies the signed-in Google account; routine cookie rotations leave SID / __Secure-1PSID
// intact, whereas switching accounts changes them
export function sessionIdentity(cookies: readonly BrowserCookie[]) {
  return canonicalText(cookies.filter(cookie => SESSION_COOKIE_NAMES.has(cookie.name)));
}

// The browser reports "no_restriction" for an explicit SameSite=None and "unspecified" (or nothing)
// for a cookie with no attribute, which Chromium treats as Lax. Mapping "unspecified" to None would
// make the non-Secure ones (SID, HSID, APISID, SIDCC) invalid, since None requires Secure.
export function sameSiteOf(value: string | null | undefined) {
  if (value === SameSite.STRICT) {
    return SameSite.STRICT;
  }

  if (value === NO_RESTRICTION) {
    return SameSite.NONE;
  }

  return SameSite.LAX;
}

export function encodeSession(cookies: readonly BrowserCookie[]) {
  return new TextEncoder().encode(JSON.stringify(cookies));
}

// Throws when the bytes are not a cookie list, so the caller can say why the session was dropped
export function decodeSession(plain: Uint8Array) {
  const parsed = browserCookiesSchema.safeParse(JSON.parse(new TextDecoder().decode(plain)));
  if (!parsed.success) {
    throw new Error(`the cookie list has an unexpected shape: ${parsed.error.message}`);
  }

  return parsed.data;
}

// The file the sealed copy of the session lives in, inside the app's data folder
export const SESSION_FILE = "google-session.bin";

// The sealed copy of the browser's session, so a restart is signed in before the extension
// reconnects. The same file and format the C# app wrote: sealed JSON of the cookie list.
export function createSessionStore({ filePath, sealer, log }: { filePath: string; sealer: SecretSealer; log: Logger }) {
  async function save(cookies: readonly BrowserCookie[]) {
    const sealed = await sealer.seal(encodeSession(cookies));
    await mkdir(path.dirname(filePath), { recursive: true });
    await writeFile(filePath, sealed);
  }

  async function load() {
    try {
      const sealed = await readFile(filePath);
      return decodeSession(await sealer.unseal(sealed));
    } catch (error) {
      if (!isMissingFileError(error)) {
        log.write(`saved Google session unreadable: ${errorMessage(error)}`);
      }

      return [];
    }
  }

  return {
    save,
    load
  };
}

export type SessionStore = ReturnType<typeof createSessionStore>;
