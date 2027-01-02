import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

import { createGoogleAccount } from "@/google/account/google-account.ts";
import { createSessionStore, hasSession, SESSION_FILE } from "@/google/session/cookies.ts";
import { sealer } from "@/wiring/secret-sealer.ts";
import { writeLog } from "@/wiring/write-log.ts";

const log = { write: writeLog };

function openStore() {
  return createSessionStore({
    filePath: path.join(appDataDir(), SESSION_FILE),
    sealer,
    log
  });
}

/** Whether a Google sign-in is saved on this PC. */
export async function hasSavedGoogleSession() {
  return hasSession(await openStore().load());
}

/** The account the app's requests to Google are made with, from the sign-in saved on this PC. */
export function openGoogleAccount() {
  return createGoogleAccount({
    store: openStore(),
    log
  });
}
