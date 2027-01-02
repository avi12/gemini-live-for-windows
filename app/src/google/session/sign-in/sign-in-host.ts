import type { BrowserCookie } from "@gemini-live/protocol/google-session";
import { bringWindowToFront } from "winui-svelte/window/foreground";

import type { Logger } from "@/google/ports.ts";
import { errorMessage } from "@/lib/error-message.ts";

import type { SignInWindow } from "./sign-in-state.ts";
import { startGoogleWebView } from "./start-web-view.ts";
import { readGoogleCookies } from "./web-view-cookies.ts";

const SIGN_IN_TITLE = "Sign in to Google - Gemini Live";
const SIGN_IN_WIDTH = 520;
const SIGN_IN_HEIGHT = 760;

/** The page in the sign-in window. */
export interface SignInPage {
  readonly source: string;
  navigate(url: string): void;
  executeScriptAsync(code: string): Promise<string>;
  onNavigationCompleted(listener: () => void): void;
}

/** The sign-in window with its browser. */
export interface SignInHost extends SignInWindow {
  onClosed(listener: () => void): void;
  startBrowser(): Promise<SignInPage>;
  readCookies(): Promise<readonly BrowserCookie[]>;
}

export interface SignInHostOptions {
  profileDir: string;
  isDebugging: boolean;
  log: Logger;
}

/** Loads what the window is made of, and answers with the way to open it. */
export async function loadSignInHost({ profileDir, isDebugging, log }: SignInHostOptions) {
  const [{ WebView2: webViewClass }, { createWindow }] = await Promise.all([
    import("winui-svelte/bindings/microsoft/ui/xaml/controls/WebView2"),
    import("winui-svelte/window")
  ]);

  return function openHost() {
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
    return {
      bringToFront: () => bringWindowToFront(host.window.appWindow.id.value),
      onClosed: listener => host.onClosed(listener),
      async startBrowser() {
        const { core } = await startGoogleWebView({
          control,
          profileDir,
          isDebugging,
          name: "sign-in"
        });
        return core;
      },
      readCookies: () =>
        readGoogleCookies({
          control,
          log
        }),
      close() {
        // The browser would outlive its window until the control is collected
        try {
          control.close();
        } catch (error) {
          log.write(`google sign-in: closing the browser: ${errorMessage(error)}`);
        }

        host.close();
      }
    } satisfies SignInHost;
  };
}
