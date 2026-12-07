import { type GlicHostEvent, GlicHostEventKind } from "@/google/glic/glic-events.ts";
import type { GlicState } from "@/google/glic/glic-state.ts";
import type { SessionSource } from "@/google/session/link/session-link.ts";
import type { createEmitter } from "@/lib/emitter.ts";

const REFRESH_GRACE_MS = 25_000;
// The extension reconnects within 30 s of the browser running it; silent past that, it is off
const RECONNECT_GRACE_MS = 40_000;

const SessionNotice = {
  // Said whichever way the session was made (in-app sign-in or the extension): the connect card that
  // follows holds the ways to fix it
  EXTENSION_SILENT: "Sign in again to continue",
  REFRESHING: "Refreshing your Google session…",
  SIGN_IN: "Sign in to Google",
  RECONNECTING: "Reconnecting to Google…",
  SETUP: "One-time setup"
} as const;

export function sessionNoticeFor({
  isConnected,
  isInstalled,
  isStale
}: {
  isConnected: boolean;
  isInstalled: boolean;
  isStale: boolean;
}) {
  if (isConnected) {
    return isStale ? SessionNotice.REFRESHING : SessionNotice.SIGN_IN;
  }

  return isInstalled ? SessionNotice.RECONNECTING : SessionNotice.SETUP;
}

// No usable session yet: say why, and ask the extension for a fresh one
export function createSessionWaiter({
  state,
  link,
  events
}: {
  state: GlicState;
  link: SessionSource;
  events: ReturnType<typeof createEmitter<GlicHostEvent>>;
}) {
  // A closed browser and a removed or disabled extension look the same here, so after a while
  // offer the setup steps too; the extension connecting hides them again
  function offerSetupIfSilent() {
    const isStillSilent = state.isActive && state.isUnavailable && !link.isExtensionConnected;
    if (!isStillSilent) {
      return;
    }

    events.emit({
      kind: GlicHostEventKind.NOTICE,
      notice: SessionNotice.EXTENSION_SILENT
    });
    events.emit({
      kind: GlicHostEventKind.EXTENSION_NEEDED,
      isNeeded: true
    });
  }

  return function waitForSession() {
    if (!state.isActive) {
      return;
    }

    const isConnected = link.isExtensionConnected;
    // A saved session only ever comes from the extension, so having one means it was installed: it
    // may only be asleep, or the browser closed
    const isInstalled = isConnected || state.session.length > 0;
    // Holding a session that failed means it went stale: Google's pages keep it fresh only while
    // they run, so have the browser refresh it. Usually that's all a "sign in" needs.
    const isStale = state.session.length > 0;
    events.emit({
      kind: GlicHostEventKind.NOTICE,
      notice: sessionNoticeFor({
        isConnected,
        isInstalled,
        isStale
      })
    });
    events.emit({
      kind: GlicHostEventKind.EXTENSION_NEEDED,
      isNeeded: !isInstalled
    });

    if (!isStale) {
      link.requestCookies();
      return;
    }

    link.requestRefresh();

    if (!isConnected) {
      setTimeout(offerSetupIfSilent, RECONNECT_GRACE_MS);
    }

    // A rotation's cookies arrive within seconds; still failing well after means really signed out
    setTimeout(() => {
      const isStillSignedOut = state.isActive && state.isUnavailable;
      if (isStillSignedOut) {
        events.emit({
          kind: GlicHostEventKind.NOTICE,
          notice: SessionNotice.SIGN_IN
        });
      }
    }, REFRESH_GRACE_MS);
  };
}
