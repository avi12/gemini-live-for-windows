import path from "node:path";

import type { DevSwapRequest } from "@gemini-live/protocol/link";
import { PageScriptName } from "@gemini-live/protocol/page-scripts";
import type { GoogleAccount } from "@gemini-live/protocol/view";

import type { Monitor } from "@/contracts/monitor.ts";
import { createEmitter } from "@/lib/emitter.ts";

import { createGoogleEngine } from "./engine/google-engine.ts";
import { createGlicHost } from "./glic/glic-host.ts";
import { keepLastFrame } from "./glic/page/last-frame.ts";
import { createHomeHost } from "./home/home-host.ts";
import type { LinkPublisher, Logger, MediaPort, SecretSealer } from "./ports.ts";
import { createSessionStore, SESSION_FILE } from "./session/cookies.ts";
import type { SessionStore } from "./session/cookies.ts";
import { CLAIM_FILE, createClaimFile } from "./session/link/extension-claims.ts";
import { createPageTextReader } from "./session/link/page-text.ts";
import { createSessionLink } from "./session/link/session-link.ts";
import type { SessionSource } from "./session/link/session-link.ts";
import { createSessionHub } from "./session/session-hub.ts";
import { createGoogleSignIn } from "./session/sign-in/google-sign-in.ts";
import { createSharedView } from "./shared-view.ts";
import type { SharedView } from "./shared-view.ts";
import { readBridgeScript } from "./web-host/bridge-script.ts";
import { createWinUiWebViewFactory } from "./web-host/winui-web-view.ts";

const GLIC_PROFILE = "WebView2";
const HOME_PROFILE = "WebView2Home";
const GLIC_WINDOW = {
  title: "Gemini Live - web client",
  width: 900,
  height: 720,
  logTag: "glic"
};
// Wide enough that the device grid lays out, not the phone view
const HOME_WINDOW = {
  title: "Gemini Live - Home",
  width: 1100,
  height: 900,
  logTag: "home"
};

function now() {
  return Date.now();
}

// What both hidden pages are built from
interface PageParts {
  dataDir: string;
  link: SessionSource;
  store: SessionStore;
  log: Logger;
  isDebugging: boolean;
}

function webViewFactory({
  window,
  profile,
  parts
}: {
  window: typeof GLIC_WINDOW | typeof HOME_WINDOW;
  profile: string;
  parts: PageParts;
}) {
  return createWinUiWebViewFactory({
    spec: {
      ...window,
      profileDir: path.join(parts.dataDir, profile)
    },
    log: parts.log
  });
}

async function readBridges(directory: string | undefined) {
  const options = directory === undefined ? {} : { directory };
  const [glic, home] = await Promise.all([
    readBridgeScript({
      name: PageScriptName.GLIC,
      ...options
    }),
    readBridgeScript({
      name: PageScriptName.HOME,
      ...options
    })
  ]);
  return {
    glic,
    home
  };
}

// The two long-lived hidden pages, each in a WebView2 of its own profile
async function createPages({
  parts,
  view,
  bridgesDir
}: {
  parts: PageParts;
  view: SharedView;
  bridgesDir: string | undefined;
}) {
  const { link, store, log, isDebugging } = parts;
  log.write("startup: Google: reading the page bridges");
  const bridges = await readBridges(bridgesDir);
  log.write("startup: Google: creating the pages");
  const glic = createGlicHost({
    factory: webViewFactory({
      window: GLIC_WINDOW,
      profile: GLIC_PROFILE,
      parts
    }),
    bridgeScript: bridges.glic,
    link,
    store,
    view,
    keepFrame: picture =>
      keepLastFrame({
        picture,
        dataDir: parts.dataDir
      }),
    log,
    now,
    isDebugging
  });
  const home = createHomeHost({
    factory: webViewFactory({
      window: HOME_WINDOW,
      profile: HOME_PROFILE,
      parts
    }),
    bridgeScript: bridges.home,
    link,
    store,
    log,
    now,
    isDebugging
  });
  return {
    glic,
    home
  };
}

// The Google-account side of the app, wired once: the session link to the extension, the two
// long-lived hidden pages (Gemini's glic page and Google Home) and a factory for the engine the pill
// controller starts. Everything it needs from outside arrives as a port. Runs on the UI worker, the
// thread the pages' WebView2 controls belong to.
export async function createGoogleServices({
  dataDir,
  media,
  sealer,
  linkPublisher,
  monitor,
  log,
  isDebugging,
  bridgesDir
}: {
  // The app's data folder (%LOCALAPPDATA%\GeminiLive): profiles and the sealed session live here
  dataDir: string;
  media: MediaPort;
  sealer: SecretSealer;
  linkPublisher: LinkPublisher;
  monitor: Monitor;
  log: Logger;
  isDebugging: boolean;
  bridgesDir?: string;
}) {
  const link = createSessionLink({
    log,
    publisher: linkPublisher,
    claimStore: createClaimFile({
      filePath: path.join(dataDir, CLAIM_FILE),
      log
    })
  });
  const hub = createSessionHub(link.source);
  const signedIn = createEmitter<GoogleAccount | null>();
  const signIn = createGoogleSignIn({
    profileDir: path.join(dataDir, GLIC_PROFILE),
    isDebugging,
    onSignedIn(cookies, account) {
      hub.adoptLocalSession(cookies);
      signedIn.emit(account);
    },
    log
  });
  const view = createSharedView({
    media,
    pageText: createPageTextReader({ readActiveTabs: link.readActiveTabs }),
    monitor,
    log
  });
  const { glic, home } = await createPages({
    parts: {
      dataDir,
      link: hub.source,
      store: createSessionStore({
        filePath: path.join(dataDir, SESSION_FILE),
        sealer,
        log
      }),
      log,
      isDebugging
    },
    view,
    bridgesDir
  });

  const parts = {
    link,
    setGoogleWay: hub.setGoogleWay,
    signIn,
    signedIn,
    view,
    glic,
    home,
    log
  };
  return {
    services: googleServices(parts),
    // Dev hot swap: the services made again by the newest code over the same link and pages, which keep
    // the session, the Live call and the extension's connection
    rebuild: () => googleServices(parts)
  };
}

function googleServices({
  link,
  setGoogleWay,
  signIn,
  signedIn,
  view,
  glic,
  home,
  log
}: {
  link: ReturnType<typeof createSessionLink>;
  setGoogleWay: ReturnType<typeof createSessionHub>["setGoogleWay"];
  signIn: ReturnType<typeof createGoogleSignIn>;
  signedIn: ReturnType<typeof createEmitter<GoogleAccount | null>>;
  view: ReturnType<typeof createSharedView>;
  glic: Awaited<ReturnType<typeof createPages>>["glic"];
  home: Awaited<ReturnType<typeof createPages>>["home"];
  log: Logger;
}) {
  return {
    // Boots the link and both pages at app start, so the first use doesn't wait for Chromium
    async warmUp() {
      await link.start();
      await Promise.all([glic.warmUp(), home.warmUp()]);
    },
    stop: () => link.stop(),
    signIn: () => signIn.open(),
    setGoogleWay,
    // The sign-in window shares the Gemini page's profile, so clearing that one signs it out too
    async signOut() {
      await Promise.all([home.signOut(), glic.signOut()]);
    },
    // Who signed in, each time the sign-in window finishes
    onSignedIn: signedIn.subscribe,
    get isExtensionLinked() {
      return link.isExtensionLinked;
    },
    onExtensionLinkChanged: link.onExtensionLinkChanged,
    // One engine per Live session, on the shared long-lived pages, sharing `shared` to begin with
    createEngine(shared: Monitor) {
      view.monitor = shared;
      view.region = undefined;
      return createGoogleEngine({
        host: glic,
        home,
        view,
        log,
        now
      });
    },
    setMicrophone: glic.setMicrophone,
    listMicrophones: glic.listMicrophones,
    voices: glic.voices,
    // Dev: the connected extensions take a build's changed files live, with no reload
    requestExtensionSwap: (request: DevSwapRequest) => link.requestExtensionSwap(request),
    // Dev: the connected extensions reload, for a change they cannot take live
    requestExtensionReload: () => link.requestExtensionReload()
  };
}
