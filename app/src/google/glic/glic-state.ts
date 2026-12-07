import type { BrowserCookie } from "@gemini-live/protocol/link";

import type { Logger } from "@/google/ports.ts";
import { fingerprint, type SessionStore } from "@/google/session/cookies.ts";
import { createDeferred } from "@/lib/emitter.ts";
import { errorMessage } from "@/lib/error-message.ts";

// What the glic host's parts share: the saved session, whether a session is wanted, and the
// promise Start waits on
export interface GlicState {
  session: readonly BrowserCookie[];
  sessionPrint: string;
  microphoneId: string | null;
  // The mute the user chose, re-applied whenever Live (re)starts listening: a call the bridge resumes
  // opens the microphone again, unmuted
  isMuted: boolean;
  isActive: boolean;
  isBooted: boolean;
  isUnavailable: boolean;
  ready: ReturnType<typeof createDeferred<void>>;
}

// The session the page now runs on: held, and saved behind for the next start
export function keepSession({
  state,
  store,
  cookies,
  log
}: {
  state: GlicState;
  store: SessionStore;
  cookies: readonly BrowserCookie[];
  log: Logger;
}) {
  state.session = cookies;
  state.sessionPrint = fingerprint(cookies);
  store.save(cookies).catch(error => log.write(`glic: saving the session failed: ${errorMessage(error)}`));
}

export function createGlicState() {
  const state: GlicState = {
    session: [],
    sessionPrint: "",
    microphoneId: null,
    isMuted: false,
    isActive: false,
    isBooted: false,
    isUnavailable: false,
    ready: createDeferred<void>()
  };
  return state;
}
