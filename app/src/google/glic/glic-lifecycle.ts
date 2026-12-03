import { isError } from "@gemini-live/protocol/zod-guard";

import type { Logger } from "@/google/ports.ts";
import { fingerprint, hasSession, type SessionStore } from "@/google/session/cookies.ts";
import type { SessionSource } from "@/google/session/session-link.ts";
import { createDeferred, type createEmitter } from "@/lib/emitter.ts";
import { errorMessage } from "@/lib/error-message.ts";

import type { GlicCommands } from "./glic-commands.ts";
import { type GlicHostEvent, GlicHostEventKind } from "./glic-events.ts";
import type { GlicState } from "./glic-state.ts";
import { GLIC_URL, type GlicWebHost } from "./glic-web-host.ts";
import type { GlicSession } from "./session/glic-session.ts";

const SEVERAL_BROWSERS_NOTICE = "Keep the Gemini Live extension on in only one browser";

// Warming the page up, starting and stopping Live on it
export function createGlicLifecycle({
  state,
  webHost,
  session,
  commands,
  store,
  link,
  events,
  log
}: {
  state: GlicState;
  webHost: GlicWebHost;
  session: GlicSession;
  commands: GlicCommands;
  store: SessionStore;
  link: SessionSource;
  events: ReturnType<typeof createEmitter<GlicHostEvent>>;
  log: Logger;
}) {
  // Boots the engine at app start with the saved session, so the first use doesn't wait for Chromium
  async function warmUp() {
    state.session = await store.load();
    state.sessionPrint = fingerprint(state.session);
    await webHost.ensureCore();
  }

  function announceSeveralBrowsers() {
    if (state.isActive) {
      events.emit({
        kind: GlicHostEventKind.NOTICE,
        notice: SEVERAL_BROWSERS_NOTICE
      });
    }
  }

  // No Live while the extension is on in several browsers. With one left, the page loads afresh,
  // since that browser's account may differ, and a wanted session starts once it has booted
  async function onSeveralBrowsers(isSeveral: boolean) {
    if (isSeveral) {
      // Stopping reports a state, so the notice goes after it
      await commands.sendStop();
      announceSeveralBrowsers();
      return;
    }

    state.isBooted = false;
    state.isUnavailable = false;
    webHost.core?.navigate(GLIC_URL);
  }

  link.onSeveralBrowsers(isSeveral => {
    onSeveralBrowsers(isSeveral).catch(error => log.write(`glic: ${errorMessage(error)}`));
  });

  // Starts Live; completes once Gemini is actually listening. No timeout: the page reports its own
  // start failure, and waiting for the browser's Google session can legitimately take a while.
  function start() {
    state.isActive = true;
    state.ready = createDeferred<void>();
    const pending = state.ready.promise;
    if (link.isInSeveralBrowsers) {
      announceSeveralBrowsers();
    } else if (!webHost.core) {
      // a crash recovery gave up earlier; this is the retry. Navigation, then Booted, starts Live
      webHost.ensureCore().catch(error => {
        log.write(`glic: rebuild failed: ${errorMessage(error)}`);
        state.ready.reject(isError(error) ? error : new Error(errorMessage(error)));
      });
    } else if (state.isUnavailable || !hasSession(state.session)) {
      session.waitForSession();
    } else if (state.isBooted) {
      void commands.sendStart();
    }

    return pending;
  }

  function stop() {
    state.isActive = false;
    state.ready.reject(new Error("stopped"));
    return commands.sendStop();
  }

  // The page's own microphone id (null = Windows' default); re-applied on every page load
  function setMicrophone(id: string | null) {
    state.microphoneId = id;
    return commands.sendMic(id);
  }

  // Remembered, so Live listening again (a resumed call) is muted again too
  function setMuted(isMuted: boolean) {
    state.isMuted = isMuted;
    return commands.sendMuted(isMuted);
  }

  return {
    warmUp,
    start,
    stop,
    setMicrophone,
    setMuted
  };
}
