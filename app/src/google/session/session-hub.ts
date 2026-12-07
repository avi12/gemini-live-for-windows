import type { BrowserCookie } from "@gemini-live/protocol/link";

import { createEmitter } from "@/lib/emitter.ts";

import type { SessionSource } from "./link/session-link.ts";

// Combines the companion browser extension's session link with in-app WebView2 sign-in behind one
// SessionSource, so glic and Home receive cookies identically from either source.
export function createSessionHub(link: SessionSource) {
  const cookiesEmitter = createEmitter<readonly BrowserCookie[]>();
  const connectedEmitter = createEmitter<undefined>();

  link.onCookies(cookies => cookiesEmitter.emit(cookies));
  link.onConnected(() => connectedEmitter.emit(undefined));

  const source: SessionSource = {
    get isExtensionConnected() {
      return link.isExtensionConnected;
    },
    get isInSeveralBrowsers() {
      return link.isInSeveralBrowsers;
    },
    onSeveralBrowsers: listener => link.onSeveralBrowsers(listener),
    onCookies: listener => cookiesEmitter.subscribe(listener),
    onConnected: listener => connectedEmitter.subscribe(() => listener()),
    requestCookies: () => link.requestCookies(),
    requestRefresh: () => link.requestRefresh()
  };

  return {
    source,
    adoptLocalSession(cookies: readonly BrowserCookie[]) {
      connectedEmitter.emit(undefined);
      cookiesEmitter.emit(cookies);
    }
  };
}
