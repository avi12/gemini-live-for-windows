import { readFile } from "node:fs/promises";
import path from "node:path";

import type { BrowserCookie } from "@gemini-live/protocol/link";
import { createWebView2Environment, startWebView2 } from "winui-svelte/messaging/web-view2";
import type { AppWindow } from "winui-svelte/window";

import { log as debugLog } from "@/core/log/log.ts";
import type { Logger } from "@/google/ports.ts";
import { SameSite, sameSiteOf } from "@/google/session/cookies.ts";
import { readGoogleCookies } from "@/google/session/web-view-cookies.ts";
import { errorMessage } from "@/lib/error-message.ts";

import {
  PermissionDecision,
  PermissionKind,
  ProcessFailureKind,
  type WebViewCore,
  type WebViewOptions
} from "./web-view-port.ts";

// Parked off-screen reads as occluded, which would throttle the page's timers; the voice must also
// play without a click inside the page. Both matter for glic and are harmless for Home.
const CHROMIUM_ARGUMENTS = [
  "--autoplay-policy=no-user-gesture-required",
  "--disable-features=CalculateNativeWinOcclusion",
  "--disable-background-timer-throttling",
  "--disable-renderer-backgrounding"
];
// Port 0: Chromium picks a free port, so debugging never collides with another app's
const DEBUG_ARGUMENT = "--remote-debugging-port=0";
const PARKED_AT = -32_000;
const NO_CONTENT = 204;

// Shared by glic and the in-app sign-in window so both attach to the same WebView2 environment
// Every page decides the debug port the same way, so they always agree on one environment
export function chromiumArguments() {
  return debugLog.isDebugPortEnabled ? [...CHROMIUM_ARGUMENTS, DEBUG_ARGUMENT] : CHROMIUM_ARGUMENTS;
}

type ValueOf<TObject> = TObject[keyof TObject];

interface WindowSpec {
  readonly title: string;
  readonly logTag: string;
  // Where this host keeps its browser profile; one per host so two Google sessions never share
  readonly profileDir: string;
  readonly width: number;
  readonly height: number;
}

// The generated bindings, loaded on first use so importing this module costs nothing
async function loadBindings() {
  const [
    webViewModule,
    environmentModule,
    sameSiteModule,
    permissionKindModule,
    permissionStateModule,
    failedKindModule,
    contextModule,
    streamModule,
    windowModule
  ] = await Promise.all([
    import("winui-svelte/bindings/microsoft/ui/xaml/controls/WebView2"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2Environment"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2CookieSameSiteKind"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2PermissionKind"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2PermissionState"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2ProcessFailedKind"),
    import("winui-svelte/bindings/microsoft/web/web-view2/core/CoreWebView2WebResourceContext"),
    import("winui-svelte/bindings/windows/storage/streams/InMemoryRandomAccessStream"),
    import("winui-svelte/window")
  ]);
  return {
    webViewClass: webViewModule.WebView2,
    environmentClass: environmentModule.CoreWebView2Environment,
    sameSiteKind: sameSiteModule.CoreWebView2CookieSameSiteKind,
    permissionKind: permissionKindModule.CoreWebView2PermissionKind,
    permissionState: permissionStateModule.CoreWebView2PermissionState,
    failedKind: failedKindModule.CoreWebView2ProcessFailedKind,
    resourceContext: contextModule.CoreWebView2WebResourceContext,
    streamClass: streamModule.InMemoryRandomAccessStream,
    createWindow: windowModule.createWindow
  };
}

type Bindings = Awaited<ReturnType<typeof loadBindings>>;
type Core = InstanceType<Bindings["webViewClass"]>["coreWebView2"];
type Environment = Awaited<ReturnType<Bindings["environmentClass"]["createWithOptionsAsync"]>>;

// Writes the browser's cookies into a WebView2's own store; the results panel does the same
function createCookieWriter({
  core,
  bindings,
  log
}: {
  core: Core;
  bindings: Pick<Bindings, "sameSiteKind">;
  log: Logger;
}) {
  const sameSiteKinds = new Map<string, ValueOf<typeof bindings.sameSiteKind>>([
    [SameSite.STRICT, bindings.sameSiteKind.Strict],
    [SameSite.LAX, bindings.sameSiteKind.Lax],
    [SameSite.NONE, bindings.sameSiteKind.None]
  ]);

  return function setCookie(saved: BrowserCookie) {
    const cookie = core.cookieManager.createCookie(saved.name, saved.value, saved.domain, saved.path);
    cookie.isSecure = saved.secure;
    cookie.isHttpOnly = saved.httpOnly;
    cookie.sameSite = sameSiteKinds.get(sameSiteOf(saved.sameSite)) ?? bindings.sameSiteKind.None;

    const expiry = saved.expirationDate;
    const hasExpiry = typeof expiry === "number";
    if (hasExpiry) {
      cookie.expires = expiry;
    }

    try {
      core.cookieManager.addOrUpdateCookie(cookie);
    } catch (error) {
      log.write(`cookie ${saved.name}@${saved.domain} rejected: ${errorMessage(error)}`);
    }
  };
}

function bindEvents({ core, bindings }: { core: Core; bindings: Bindings }) {
  const permissionKinds = new Map<number, PermissionKind>([
    [bindings.permissionKind.Microphone, PermissionKind.MICROPHONE],
    [bindings.permissionKind.Camera, PermissionKind.CAMERA]
  ]);
  const permissionStates = new Map<PermissionDecision, ValueOf<typeof bindings.permissionState>>([
    [PermissionDecision.ALLOW, bindings.permissionState.Allow],
    [PermissionDecision.DENY, bindings.permissionState.Deny],
    [PermissionDecision.DEFAULT, bindings.permissionState.Default]
  ]);

  return {
    onMessage(listener) {
      core.onWebMessageReceived((_sender, args) => listener(args.webMessageAsJson));
    },
    onProcessFailed(listener) {
      core.onProcessFailed((_sender, args) => {
        const isBrowserDead = args.processFailedKind === bindings.failedKind.BrowserProcessExited;
        listener(isBrowserDead ? ProcessFailureKind.BROWSER_EXITED : ProcessFailureKind.OTHER);
      });
    },
    onPermission(decide) {
      core.onPermissionRequested((_sender, args) => {
        const decision = decide(permissionKinds.get(args.permissionKind) ?? PermissionKind.OTHER);
        const isDefault = decision === PermissionDecision.DEFAULT;
        if (isDefault) {
          return;
        }

        args.state = permissionStates.get(decision) ?? bindings.permissionState.Default;
        args.handled = true;
      });
    },
    onNavigation(isAllowed) {
      core.onNavigationStarting((_sender, args) => {
        const isRefused = !isAllowed(args.uri);
        if (isRefused) {
          args.cancel = true;
        }
      });
    }
  } satisfies Pick<WebViewCore, "onMessage" | "onProcessFailed" | "onPermission" | "onNavigation">;
}

function bindActions({
  control,
  core,
  environment,
  bindings,
  log
}: {
  control: InstanceType<Bindings["webViewClass"]>;
  core: Core;
  environment: Environment;
  bindings: Bindings;
  log: Logger;
}) {
  const setCookie = createCookieWriter({
    core,
    bindings,
    log
  });

  // The document-start script set last, removed when another replaces it
  const injected: { id: string | undefined } = { id: undefined };

  return {
    navigate: url => core.navigate(url),
    reload: () => core.reload(),
    postMessage: json => core.postWebMessageAsJson(json),
    async injectScript(code) {
      const id = await core.addScriptToExecuteOnDocumentCreatedAsync(code);
      if (injected.id !== undefined) {
        core.removeScriptToExecuteOnDocumentCreated(injected.id);
      }

      injected.id = id;
    },
    async runScript(code) {
      await core.executeScriptAsync(code);
    },
    blockRequests({ filter, shouldBlock }) {
      core.addWebResourceRequestedFilter(filter, bindings.resourceContext.All);
      core.onWebResourceRequested((_sender, args) => {
        const isBlocked = shouldBlock ? shouldBlock() : true;
        if (!isBlocked) {
          return;
        }

        args.response = environment.createWebResourceResponse(new bindings.streamClass(), NO_CONTENT, "No Content", "");
      });
    },
    setCookies(cookies) {
      for (const cookie of cookies) {
        setCookie(cookie);
      }
    },
    readGoogleCookies: () =>
      readGoogleCookies({
        control,
        log
      }),
    async callDevTools({ method, params }) {
      await core.callDevToolsProtocolMethodAsync(method, JSON.stringify(params));
    }
  } satisfies Omit<WebViewCore, "source" | "onMessage" | "onProcessFailed" | "onPermission" | "onNavigation">;
}

async function logDebugPort({ spec, log }: { spec: WindowSpec; log: Logger }) {
  try {
    const file = path.join(spec.profileDir, "EBWebView", "DevToolsActivePort");
    const [port] = (await readFile(file, "utf8")).split(/\r?\n/);
    log.write(`${spec.logTag}: devtools on localhost:${port}`);
  } catch (error) {
    log.write(`${spec.logTag}: devtools port unknown: ${errorMessage(error)}`);
  }
}

function closeWindow({
  window,
  spec,
  log,
  replacing
}: {
  window: AppWindow<object> | undefined;
  spec: WindowSpec;
  log: Logger;
  replacing: Replacing;
}) {
  replacing.isActive = true;
  try {
    window?.close();
  } catch (error) {
    log.write(`${spec.logTag}: closing the crashed window: ${errorMessage(error)}`);
  } finally {
    replacing.isActive = false;
  }
}

// True while this module itself closes the parked window to replace it
interface Replacing {
  isActive: boolean;
}

function openParkedWindow({
  bindings,
  control,
  spec,
  log,
  replacing
}: {
  bindings: Bindings;
  control: InstanceType<Bindings["webViewClass"]>;
  spec: WindowSpec;
  log: Logger;
  replacing: Replacing;
}) {
  const host = bindings.createWindow({
    control,
    title: spec.title,
    size: {
      width: spec.width,
      height: spec.height
    },
    isToolWindow: true,
    isActivatable: false,
    isShownInSwitchers: false,
    // Task Manager or the window list can ask the parked window to close; it stays, as
    // GoogleWebViewHost.cs cancels Closing. The library asks on a close from code too, so the
    // replacement of a crashed control's window is let through.
    onclosing() {
      if (replacing.isActive) {
        return false;
      }

      log.write(`${spec.logTag}: the parked window was asked to close; kept`);
      return true;
    }
  });
  host.window.appWindow.moveAndResize({
    x: PARKED_AT,
    y: PARKED_AT,
    width: spec.width,
    height: spec.height
  });
  return host;
}

// Builds the hidden WebView2 for one host over winui-svelte's generated bindings. The control lives
// in a shown, tool-style, non-activatable window parked off-screen: shown, because a hidden or
// occluded Chromium window throttles its page; parked and tool-style, so nobody sees it or finds
// it in Alt+Tab. Every create() replaces the previous window.
//
// Unproven without a desktop session: that such a window keeps Chromium's page at full speed, that
// the environment's folder and flags reach the browser, that an empty response stops
// RotateCookies, and that a rebuilt control starts cleanly after a browser crash.
export function createWinUiWebViewFactory({ spec, log }: { spec: WindowSpec; log: Logger }) {
  let previous: AppWindow<object> | undefined;
  const replacing: Replacing = { isActive: false };

  async function create({ isDebugging }: WebViewOptions) {
    const bindings = await loadBindings();
    // A browser-process crash leaves the old control permanently invalid; drop its window
    closeWindow({
      window: previous,
      spec,
      log,
      replacing
    });

    const control = new bindings.webViewClass();
    const host = openParkedWindow({
      bindings,
      control,
      spec,
      log,
      replacing
    });
    previous = host;

    // The library's start explains a failure (a profile folder another browser process holds, a
    // runtime that is missing) where the bare control only leaves a null core behind
    const environment = await createWebView2Environment({
      userDataFolder: spec.profileDir,
      additionalBrowserArguments: chromiumArguments()
    });
    await startWebView2({
      control,
      environment
    });
    const core = control.coreWebView2;
    const isStarted = core !== null;
    if (!isStarted) {
      throw new Error(
        `${spec.logTag}: the browser started without a page (environment in ${environment.userDataFolder})`
      );
    }

    core.settings.areDevToolsEnabled = isDebugging;
    core.settings.isStatusBarEnabled = false;

    if (debugLog.isDebugPortEnabled) {
      void logDebugPort({
        spec,
        log
      });
    }

    const webView: WebViewCore = {
      get source() {
        return core.source;
      },
      ...bindEvents({
        core,
        bindings
      }),
      ...bindActions({
        control,
        core,
        environment,
        bindings,
        log
      })
    };
    return webView;
  }

  return { create };
}
