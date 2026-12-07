import type { BrowserCookie } from "@gemini-live/protocol/link";

import type { MediaPort } from "@/google/ports.ts";
import type { SessionStore } from "@/google/session/cookies.ts";
import type { SessionSource } from "@/google/session/link/session-link.ts";
import { createSharedView } from "@/google/shared-view.ts";
import { createFakeWebViewFactory, type FakeWebView } from "@/google/web-host/fake-web-view.ts";

import { type GlicHostEvent } from "./glic-events.ts";
import { createGlicHost } from "./glic-host.ts";

export const REFRESH_GRACE_MS = 25_000;
export const RECONNECT_GRACE_MS = 40_000;
export const RESTART_BUDGET = 3;
export const BREAKS = RESTART_BUDGET + 1;
export const PULL_ID = 5;
const PAGE_MESSAGE_ID = 99;
// a key down and a key up for each of the two characters of "hi"
export const KEY_EVENTS_FOR_HI = 4;

const MONITOR = {
  deviceName: "D1",
  index: 1,
  isPrimary: true,
  x: 0,
  y: 0,
  width: 100,
  height: 100,
  workRight: 100,
  workBottom: 100,
  refreshRateHertz: 60
};

export function cookie(name: string) {
  const result: BrowserCookie = {
    name,
    value: "v",
    domain: ".google.com",
    path: "/",
    secure: true,
    httpOnly: true
  };
  return result;
}

export function setup({ saved = [] }: { saved?: BrowserCookie[] } = {}) {
  const factory = createFakeWebViewFactory();
  const saves: BrowserCookie[][] = [];
  const store: SessionStore = {
    load: async () => saved,
    async save(cookies) {
      saves.push([...cookies]);
    }
  };
  const cookieListeners: ((cookies: readonly BrowserCookie[]) => void)[] = [];
  const requests = {
    cookies: 0,
    refreshes: 0
  };
  const severalListeners: ((isSeveral: boolean) => void)[] = [];
  const browsers = { isSeveral: false };
  const link: SessionSource = {
    isExtensionConnected: false,
    get isInSeveralBrowsers() {
      return browsers.isSeveral;
    },
    onSeveralBrowsers(listener) {
      severalListeners.push(listener);
      return () => undefined;
    },
    onCookies(listener) {
      cookieListeners.push(listener);
      return () => undefined;
    },
    onConnected: () => () => undefined,
    requestCookies() {
      requests.cookies += 1;
    },
    requestRefresh() {
      requests.refreshes += 1;
    }
  };
  const media: MediaPort = {
    grab: async () => ({
      jpeg: new Uint8Array([1, 2]),
      width: 10,
      height: 5
    }),
    readScreenText: async () => undefined,
    async openWebcam() {
      throw new Error("no camera");
    }
  };
  const view = createSharedView({
    media,
    monitor: MONITOR,
    log: {
      write: () => undefined
    }
  });
  const host = createGlicHost({
    factory,
    bridgeScript: "bridge();",
    link,
    store,
    view,
    log: {
      write: () => undefined
    },
    now: () => Date.now(),
    isDebugging: false
  });
  const events: GlicHostEvent[] = [];
  host.onEvent(event => events.push(event));
  return {
    factory,
    host,
    events,
    saves,
    requests,
    setSeveralBrowsers(this: void, isSeveral: boolean) {
      browsers.isSeveral = isSeveral;
      for (const listener of severalListeners) {
        listener(isSeveral);
      }
    },
    adopt(this: void, cookies: BrowserCookie[]) {
      for (const listener of cookieListeners) {
        listener(cookies);
      }
    }
  };
}

export function flush() {
  return new Promise<void>(resolve => setImmediate(resolve));
}

// The page announces itself the way its bridge does
export function pageSends({ view, type, data }: { view: FakeWebView | undefined; type: string; data?: unknown }) {
  view?.fromPage({
    id: PAGE_MESSAGE_ID,
    type,
    data: data ?? null,
    timestamp: 0
  });
}
