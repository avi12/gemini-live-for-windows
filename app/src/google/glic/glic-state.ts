import type { BrowserCookie } from "@gemini-live/protocol/link";

import { createDeferred } from "@/lib/emitter.ts";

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
