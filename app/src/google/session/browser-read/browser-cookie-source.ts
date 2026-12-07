import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { BrowserCookie } from "@gemini-live/protocol/link";
import { z } from "@gemini-live/protocol/zod";

import { appDataFolders } from "@/core/link/signed-in-browser.ts";
import { googleAuthCookies, hasSession, NO_RESTRICTION, SameSite } from "@/google/session/cookies.ts";
import { errorCode } from "@/lib/error-guards.ts";
import { noop } from "@/lib/noop.ts";

import type { ChosenBrowserProfile } from "./browser-choice.ts";
import { openDebugSession } from "./debug-session.ts";
import { copyProfileForReading } from "./profile-copy.ts";

const TEMP_PREFIX = "gemini-live-cookie-read-";
const NO_COOKIES: readonly BrowserCookie[] = [];
// A browser just ended can hold its files for a moment
const REMOVE_RETRIES = 5;

// CDP's own spelling of SameSite, and the browser-extension API's one that cookies.ts's sameSiteOf
// expects; this is the one place that bridges them
const CdpSameSite = {
  STRICT: "Strict",
  LAX: "Lax",
  NONE: "None"
} as const;
type CdpSameSite = (typeof CdpSameSite)[keyof typeof CdpSameSite];

const SAME_SITE_TO_EXTENSION = {
  [CdpSameSite.NONE]: NO_RESTRICTION,
  [CdpSameSite.STRICT]: SameSite.STRICT,
  [CdpSameSite.LAX]: SameSite.LAX
} as const satisfies Record<CdpSameSite, string>;

// Chromium's Storage.getCookies shape; only what the app's own BrowserCookie needs. Parsed rather
// than cast: it comes off the wire from the browser's own DevTools protocol, over send()'s own
// schema-checked round trip (cdp-client.ts).
const cdpCookieSchema = z.object({
  name: z.string(),
  value: z.string(),
  domain: z.string(),
  path: z.string(),
  secure: z.boolean(),
  httpOnly: z.boolean(),
  sameSite: z.enum(CdpSameSite).optional(),
  expires: z.number()
});
type CdpCookie = z.infer<typeof cdpCookieSchema>;

const getCookiesResultSchema = z.object({ cookies: z.array(cdpCookieSchema) });

function toBrowserCookie(cookie: CdpCookie) {
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite && SAME_SITE_TO_EXTENSION[cookie.sameSite],
    expirationDate: cookie.expires > 0 ? cookie.expires : null
  } satisfies BrowserCookie;
}

// Browser X's cookie store holds its own lock the whole time it runs (confirmed on Edge, which
// opens it with no sharing at all), so copying it genuinely never succeeds while that browser is
// up; Chrome's own store stayed share-readable throughout the same test. Thrown once every
// candidate profile hit this, so the caller can tell "locked" apart from "signed out everywhere".
export class CookiesLockedError extends Error {
  constructor(browserName: string) {
    super(`${browserName}'s cookies are locked while it's running`);
    this.name = "CookiesLockedError";
  }
}

async function readOneProfile({
  executable,
  sourceDataDir,
  profileDirectory
}: {
  executable: string;
  sourceDataDir: string;
  profileDirectory: string;
}) {
  const targetDataDir = await mkdtemp(path.join(tmpdir(), TEMP_PREFIX));
  // The copy holds the account's details, so it goes even when copying or launching fails
  try {
    await copyProfileForReading({
      sourceDataDir,
      profileFolder: profileDirectory,
      targetDataDir
    });

    const session = await openDebugSession({
      executable,
      userDataDir: targetDataDir,
      profileDirectory
    });
    try {
      const response = await session.cdp.send("Storage.getCookies", getCookiesResultSchema);
      if (process.env["GEMINI_LIVE_COOKIE_DEBUG"]) {
        console.log(`  [debug] ${profileDirectory}: ${response.cookies.length} total cookies, domains:`, [
          ...new Set(response.cookies.map(cookie => cookie.domain))
        ]);
      }

      return googleAuthCookies(response.cookies.map(toBrowserCookie));
    } finally {
      await session.close();
    }
  } finally {
    await rm(targetDataDir, {
      recursive: true,
      force: true,
      maxRetries: REMOVE_RETRIES
    }).catch(noop);
  }
}

// One full read: a throwaway profile copy, a short-lived headless instance of the browser itself
// on it, asked over its own DevTools protocol for its (already decrypted) cookies, every step then
// torn down. The browser does its own decryption; nothing here touches its cookie encryption.
//
// "Signed in to Chrome's sync" and "has a live google.com cookie" are different facts, so this
// tries the candidate profiles in order and keeps the first with a real session, rather than
// trusting browser-choice.ts's best guess alone.
export async function readBrowserCookies({ browser, executable, profileCandidates }: ChosenBrowserProfile) {
  const folders = appDataFolders();
  const sourceDataDir = path.join(folders[browser.dataRoot], browser.userDataDir);
  let isEveryAttemptLocked = profileCandidates.length > 0;

  for (const profileDirectory of profileCandidates) {
    try {
      const auth = await readOneProfile({
        executable,
        sourceDataDir,
        profileDirectory
      });
      isEveryAttemptLocked = false;

      if (hasSession(auth)) {
        return auth;
      }
    } catch (error) {
      const isLocked = errorCode(error) === "EBUSY";
      isEveryAttemptLocked &&= isLocked;

      if (!isLocked) {
        throw error;
      }
    }
  }

  if (isEveryAttemptLocked) {
    throw new CookiesLockedError(browser.name);
  }

  return NO_COOKIES;
}
