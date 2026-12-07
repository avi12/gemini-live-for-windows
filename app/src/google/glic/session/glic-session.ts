import type { BrowserCookie } from "@gemini-live/protocol/link";

import { type GlicHostEvent, GlicHostEventKind } from "@/google/glic/glic-events.ts";
import { type GlicState, keepSession } from "@/google/glic/glic-state.ts";
import { GLIC_URL, type GlicWebHost } from "@/google/glic/glic-web-host.ts";
import type { Logger } from "@/google/ports.ts";
import { fingerprint, hasSession, sessionIdentity, type SessionStore } from "@/google/session/cookies.ts";
import type { SessionSource } from "@/google/session/link/session-link.ts";
import type { createEmitter } from "@/lib/emitter.ts";

import { createSessionWaiter } from "./glic-session-wait.ts";

// The browser's Google session as the page sees it: waiting for one, and taking each rotation
export function createGlicSession({
  state,
  webHost,
  link,
  store,
  events,
  log
}: {
  state: GlicState;
  webHost: GlicWebHost;
  link: SessionSource;
  store: SessionStore;
  events: ReturnType<typeof createEmitter<GlicHostEvent>>;
  log: Logger;
}) {
  function adoptSession(cookies: readonly BrowserCookie[]) {
    const print = fingerprint(cookies);
    const isUnchanged = print === state.sessionPrint;
    if (isUnchanged) {
      return;
    }

    const isAccountChanged = hasSession(state.session) && sessionIdentity(state.session) !== sessionIdentity(cookies);
    keepSession({
      state,
      store,
      cookies,
      log
    });

    const core = webHost.core;
    if (!core) {
      return;
    }

    core.setCookies(cookies);
    log.write("glic: session updated");

    // A page that loaded without a valid session, or whose account changed, has to start over
    const isPageUsable = state.isBooted && !state.isUnavailable && !isAccountChanged;
    if (isPageUsable) {
      return;
    }

    state.isUnavailable = false;
    core.navigate(GLIC_URL);
  }

  link.onCookies(adoptSession);
  link.onConnected(() =>
    events.emit({
      kind: GlicHostEventKind.EXTENSION_NEEDED,
      isNeeded: false
    })
  );

  return {
    waitForSession: createSessionWaiter({
      state,
      link,
      events
    })
  };
}

export type GlicSession = ReturnType<typeof createGlicSession>;
