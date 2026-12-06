import { LiveStatus } from "@/contracts/live-engine.ts";
import type { Logger } from "@/google/ports.ts";
import type { GlicProtocolMap } from "@/google/protocols/glic.ts";
import { fingerprint, hasSession, type SessionStore } from "@/google/session/cookies.ts";
import type { SessionSource } from "@/google/session/session-link.ts";
import { decideHiddenPagePermission, isGoogleNavigation } from "@/google/web-host/guards/policies.ts";
import { createWebHost, RecoveryFailure } from "@/google/web-host/web-host.ts";
import type { WebViewCore, WebViewFactory } from "@/google/web-host/web-view-port.ts";
import type { createEmitter } from "@/lib/emitter.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { type GlicHostEvent, GlicHostEventKind } from "./glic-events.ts";
import type { GlicState } from "./glic-state.ts";

export const GLIC_URL = "https://gemini.google.com/glic";
export const SEND_TIMEOUT_MS = 3000;
// The page waits up to 6 s for its text box, and up to 30 s for an answer plus a few settles
export const SUBMIT_TIMEOUT_MS = 45_000;

// When signed in directly inside WebView2 (no extension), WebView2 rotates its own cookies, so
// prefer the profile's live jar over an older saved snapshot and keep the saved copy in step
async function seedFromProfileOrSaved({
  core,
  state,
  store,
  log
}: {
  core: WebViewCore;
  state: GlicState;
  store: SessionStore;
  log: Logger;
}) {
  try {
    const existing = (await core.readGoogleCookies?.()) ?? [];
    if (hasSession(existing)) {
      state.session = existing;
      state.sessionPrint = fingerprint(existing);
      store.save(existing).catch(error => log.write(`glic: saving profile session failed: ${errorMessage(error)}`));
      core.navigate(GLIC_URL);
      return;
    }
  } catch (error) {
    log.write(`glic: reading profile cookies failed: ${errorMessage(error)}`);
  }

  core.setCookies(state.session);
  core.navigate(GLIC_URL);
}

export function createGlicWebHost({
  factory,
  bridgeScript,
  link,
  store,
  state,
  events,
  log,
  now,
  isDebugging
}: {
  factory: WebViewFactory;
  bridgeScript: string;
  link: SessionSource;
  store: SessionStore;
  state: GlicState;
  events: ReturnType<typeof createEmitter<GlicHostEvent>>;
  log: Logger;
  now: () => number;
  isDebugging: boolean;
}) {
  return createWebHost<GlicProtocolMap>({
    name: "glic",
    factory,
    bridgeScript,
    messageTimeoutMs: SUBMIT_TIMEOUT_MS,
    isDebugging,
    isNavigationAllowed: isGoogleNavigation,
    decidePermission: decideHiddenPagePermission,
    shouldBlockRotation: () => link.isExtensionConnected,
    log,
    now,
    onCoreReady(core) {
      state.isBooted = false;
      log.write(`glic: ${state.session.length} saved Google cookies, extension connected=${link.isExtensionConnected}`);

      const canReadProfile = core.readGoogleCookies !== undefined && !link.isExtensionConnected;
      if (canReadProfile) {
        void seedFromProfileOrSaved({
          core,
          state,
          store,
          log
        });
        return;
      }

      core.setCookies(state.session);
      core.navigate(GLIC_URL);
    },
    onRecovering() {
      state.isBooted = false;
      events.emit({
        kind: GlicHostEventKind.NOTICE,
        notice: LiveStatus.RECONNECTING
      });
    },
    onRecoveryFailed({ reason, cause }) {
      state.ready.reject(cause ?? new Error("Gemini keeps crashing."));
      events.emit({
        kind: GlicHostEventKind.FAILED,
        message:
          reason === RecoveryFailure.CRASH_LOOP
            ? "Gemini keeps crashing; try again shortly."
            : "Couldn't restart Gemini."
      });
    }
  });
}

export type GlicWebHost = ReturnType<typeof createGlicWebHost>;
