import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import type { BrowserCookie } from "@gemini-live/protocol/link";
import { z } from "@gemini-live/protocol/zod";

import { appDataFolders } from "@/core/link/signed-in-browser.ts";
import { authCookies, hasSession } from "@/google/session/cookies.ts";
import { errorCode } from "@/lib/error-guards.ts";

import type { ChosenBrowserProfile } from "./browser-choice.ts";
import { openDebugSession } from "./debug-session.ts";
import { copyProfileForReading } from "./profile-copy.ts";

const TEMP_PREFIX = "gemini-live-cookie-read-";
const NO_COOKIES: readonly BrowserCookie[] = [];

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
  sameSite: z.enum(["Strict", "Lax", "None"]).optional(),
  expires: z.number()
});
type CdpCookie = z.infer<typeof cdpCookieSchema>;

const getCookiesResultSchema = z.object({ cookies: z.array(cdpCookieSchema) });

// CDP's own spelling of SameSite; cookies.ts's sameSiteOf expects the browser-extension API's
// spelling, so this is the one place that bridges them
function toExtensionSameSite(value: CdpCookie["sameSite"]) {
  switch (value) {
    case "None":
      return "no_restriction";
    case "Strict":
      return "strict";
    case "Lax":
      return "lax";
    default:
      return undefined;
  }
}

function toBrowserCookie(cookie: CdpCookie) {
  return {
    name: cookie.name,
    value: cookie.value,
    domain: cookie.domain,
    path: cookie.path,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: toExtensionSameSite(cookie.sameSite),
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
  await copyProfileForReading({
    sourceDataDir,
    profileFolder: profileDirectory,
    targetDataDir
  });

  const session = await openDebugSession({
    executable,
    userDataDir: targetDataDir,
    profileDirectory,
    cleanupDir: targetDataDir
  });
  try {
    const response = await session.cdp.send("Storage.getCookies", getCookiesResultSchema);
    if (process.env["GEMINI_LIVE_COOKIE_DEBUG"]) {
      console.log(`  [debug] ${profileDirectory}: ${response.cookies.length} total cookies, domains:`, [
        ...new Set(response.cookies.map(cookie => cookie.domain))
      ]);
    }

    return authCookies(response.cookies.map(toBrowserCookie));
  } finally {
    await session.close();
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
