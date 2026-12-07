// Gemini Live for Windows - Google session link.
//
// The desktop app runs the real Gemini web client in its own WebView2, signed in with THIS
// browser's Google session. The browser stays the only owner of that session: Google rotates
// its auth cookies here (e.g. __Secure-1PSIDTS), on its own pages or when this worker asks it to,
// and every rotation is pushed straight to the app over a loopback WebSocket. The app never rotates
// the cookies itself, so the two can't invalidate each other.

import { isGoogleCookie } from "@gemini-live/protocol/google-session";

import { recordInstall } from "@/lib/instance";
import { announceClaim, ensureLinkConnected, pushSessionSoon } from "@/lib/link";
import { nextRotationAt, rotateGoogleSession } from "@/lib/refresh";
import { reloadIfUpdated } from "@/lib/self-update";

// Wakes the suspendable MV3 worker so a link dropped while it slept (e.g. the app launched
// later) reconnects within 30 seconds, Chrome's floor for a periodic alarm (since Chrome 120).
const LINK_KEEPALIVE_MINUTES = 0.5;

/** Every alarm this worker creates; onAlarm dispatches on the name. */
enum AlarmName {
  /** Periodic keepalive that reconnects a dropped link. */
  LINK = "link",
  /** The next rotation of the Google session, so it stays fresh with no Google page open. */
  ROTATE = "rotate"
}

async function scheduleRotation() {
  await browser.alarms.create(AlarmName.ROTATE, { when: await nextRotationAt() });
}

// The keepalive runs far more often than a rotation is due, so it only schedules one when none is
// waiting: scheduling again would keep pushing it back
async function scheduleMissingRotation() {
  const scheduled = await browser.alarms.get(AlarmName.ROTATE);
  if (!scheduled) {
    await scheduleRotation();
  }
}

async function rotateAndReschedule() {
  await rotateGoogleSession();
  await scheduleRotation();
}

// WXT discovers entrypoints by their default export, so this one file is exempt from the
// named-exports rule.
export default defineBackground(() => {
  // Every worker start (install, browser launch, dev reload, idle wake) reconnects, and the
  // link pushes the session the moment it opens.
  ensureLinkConnected();
  // The user dragging the folder onto this browser (again) claims the session for it: the app then
  // retires the extension in every other browser
  browser.runtime.onInstalled.addListener(async details => {
    ensureLinkConnected();
    const isClaim = await recordInstall(details);
    if (isClaim) {
      await announceClaim();
    }
  });
  browser.runtime.onStartup.addListener(() => ensureLinkConnected());

  void browser.alarms.create(AlarmName.LINK, { periodInMinutes: LINK_KEEPALIVE_MINUTES });
  browser.alarms.onAlarm.addListener(async alarm => {
    if (alarm.name === AlarmName.ROTATE) {
      await rotateAndReschedule();
      return;
    }

    if (alarm.name !== AlarmName.LINK) {
      return;
    }

    ensureLinkConnected();
    // The keepalive also starts the rotation schedule, and restores it if it was ever lost
    await scheduleMissingRotation();
    // A failed read is a copy still being written; the next alarm reads it again
    await reloadIfUpdated().catch(() => undefined);
  });

  browser.cookies.onChanged.addListener(({ cookie }) => {
    if (!isGoogleCookie(cookie)) {
      return;
    }

    pushSessionSoon();
  });
});
