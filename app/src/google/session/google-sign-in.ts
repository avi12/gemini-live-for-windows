import type { BrowserCookie } from "@gemini-live/protocol/link";
import { z } from "@gemini-live/protocol/zod";
import { createWebView2Environment, startWebView2 } from "winui-svelte/messaging/web-view2";
import type { AppWindow } from "winui-svelte/window";
import { bringWindowToFront } from "winui-svelte/window/foreground";

import type { Logger } from "@/google/ports.ts";
import { chromiumArguments } from "@/google/web-host/winui-web-view.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { hasSession } from "./cookies.ts";
import { readGoogleCookies } from "./web-view-cookies.ts";

const SIGN_IN_URL = "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fgemini.google.com%2Fglic";
const SIGN_IN_TITLE = "Sign in to Google - Gemini Live";
const SIGN_IN_WIDTH = 520;
const SIGN_IN_HEIGHT = 760;
const GEMINI_HOST = "gemini.google.com";

const HTTPS_PROTOCOL = "https:";

// An https address on Gemini: where Google redirects back to after a completed sign-in
export const signInCompleteUriSchema = z
  .string()
  .refine(uri => {
    const parsed = URL.parse(uri);
    return parsed?.protocol === HTTPS_PROTOCOL && parsed.hostname === GEMINI_HOST;
  })
  .brand<"SignInCompleteUri">();
export type SignInCompleteUri = z.infer<typeof signInCompleteUriSchema>;

// True once Google redirects back to Gemini after a completed sign-in
export function isSignInCompleteUri(uri: string): uri is SignInCompleteUri {
  return signInCompleteUriSchema.safeParse(uri).success;
}

async function loadWindowBindings() {
  const [webViewModule, windowModule] = await Promise.all([
    import("winui-svelte/bindings/microsoft/ui/xaml/controls/WebView2"),
    import("winui-svelte/window")
  ]);
  return {
    webViewClass: webViewModule.WebView2,
    createWindow: windowModule.createWindow
  };
}

// Opens a visible WebView2 sign-in window sharing glic's profile folder, so signing in populates
// glic's cookie store directly (no browser extension, no daily-driver cookie extraction). Once
// Google redirects back to gemini.google.com with a live session, the window closes and hands the
// auth cookies to `onSignedIn` so the sealed store and Home stay in step.
export function createGoogleSignIn({
  profileDir,
  isDebugging,
  onSignedIn,
  log
}: {
  profileDir: string;
  isDebugging: boolean;
  onSignedIn: (cookies: readonly BrowserCookie[]) => void;
  log: Logger;
}) {
  let active: AppWindow<object> | undefined;

  async function open() {
    if (active) {
      bringWindowToFront(active.window.appWindow.id.value);
      return;
    }

    const { webViewClass, createWindow } = await loadWindowBindings();
    const control = new webViewClass();
    const host = createWindow({
      control,
      title: SIGN_IN_TITLE,
      size: {
        width: SIGN_IN_WIDTH,
        height: SIGN_IN_HEIGHT
      },
      isActivatable: true,
      isShownInSwitchers: true
    });
    active = host;
    host.onClosed(() => {
      if (active === host) {
        active = undefined;
      }
    });
    bringWindowToFront(host.window.appWindow.id.value);

    try {
      const environment = await createWebView2Environment({
        userDataFolder: profileDir,
        additionalBrowserArguments: chromiumArguments()
      });
      await startWebView2({
        control,
        environment
      });
      const core = control.coreWebView2;
      if (!core) {
        throw new Error("sign-in WebView2 started without a core");
      }

      core.settings.areDevToolsEnabled = isDebugging;
      core.settings.isStatusBarEnabled = false;

      let isFinished = false;
      core.onNavigationCompleted(() => {
        const isAtGemini = !isFinished && isSignInCompleteUri(core.source);
        if (!isAtGemini) {
          return;
        }

        void readGoogleCookies({
          control,
          log
        })
          .then(cookies => {
            const isSignedIn = !isFinished && hasSession(cookies);
            if (!isSignedIn) {
              return;
            }

            isFinished = true;
            log.write(`google sign-in: captured ${cookies.length} auth cookies`);
            host.close();
            onSignedIn(cookies);
          })
          .catch(error => log.write(`google sign-in: reading cookies failed: ${errorMessage(error)}`));
      });

      core.navigate(SIGN_IN_URL);
    } catch (error) {
      log.write(`google sign-in: failed to open: ${errorMessage(error)}`);
      host.close();
      throw error;
    }
  }

  return { open };
}
