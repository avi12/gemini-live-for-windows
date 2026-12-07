import type { BrowserCookie } from "@gemini-live/protocol/link";
import type { GoogleAccount } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";
import { createWebView2Environment, startWebView2 } from "winui-svelte/messaging/web-view2";
import type { AppWindow } from "winui-svelte/window";
import { bringWindowToFront } from "winui-svelte/window/foreground";

import type { Logger } from "@/google/ports.ts";
import { chromiumArguments } from "@/google/web-host/winui-web-view.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { hasSession } from "./cookies.ts";
import { ACCOUNT_LIST_URL, parseAccountList } from "./read-account.ts";
import { readGoogleCookies } from "./web-view-cookies.ts";

const SIGN_IN_URL = "https://accounts.google.com/AccountChooser?continue=https%3A%2F%2Fgemini.google.com%2Fglic";
const SIGN_IN_TITLE = "Sign in to Google - Gemini Live";
const SIGN_IN_WIDTH = 520;
const SIGN_IN_HEIGHT = 760;
const GEMINI_HOST = "gemini.google.com";

const HTTPS_PROTOCOL = "https:";
const ACCOUNT_WAIT_MILLISECONDS = 6000;
// How much of the account list's text is logged, to tell its format: enough for its first tag
const LOGGED_TEXT_LENGTH = 16;

// What reading the account needs of the sign-in window's page
interface SignInPage {
  readonly source: string;
  navigate(url: string): void;
  onNavigationCompleted(handler: () => void): unknown;
  executeScriptAsync(code: string): Promise<string>;
}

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

// The window's page loads Google's list of signed-in accounts and reads its text. Google answering slowly
// or not at all gives null after the wait, so the sign-in itself never hangs on it.
async function readAccount({ core, log }: { core: SignInPage; log: Logger }) {
  const { promise, resolve } = Promise.withResolvers<GoogleAccount | null>();
  const timer = setTimeout(() => {
    log.write("google sign-in: the account list did not load in time");
    resolve(null);
  }, ACCOUNT_WAIT_MILLISECONDS);
  core.onNavigationCompleted(() => {
    const isList = core.source.startsWith(ACCOUNT_LIST_URL);
    if (!isList) {
      return;
    }

    core
      .executeScriptAsync("document.body.innerText")
      .then(result => {
        const text = String(JSON.parse(result));
        const account = parseAccountList(text);
        // Only its shape is logged: the text holds a name and an address
        log.write(
          `google sign-in: the account list is ${text.length} characters, ${account ? "with" : "without"} an account, starting ${JSON.stringify(text.slice(0, LOGGED_TEXT_LENGTH))}`
        );
        resolve(account);
      })
      .catch(error => {
        log.write(`google sign-in: reading the account list failed: ${errorMessage(error)}`);
        resolve(null);
      });
  });
  core.navigate(ACCOUNT_LIST_URL);
  const account = await promise;
  clearTimeout(timer);
  return account;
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
  onSignedIn: (cookies: readonly BrowserCookie[], account: GoogleAccount | null) => void;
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

      // Asks Google who just signed in (its list of accounts, in this same window), then closes it and
      // hands the cookies and the account on; an answer that does not come leaves the account unknown
      async function finish(cookies: readonly BrowserCookie[]) {
        const account = await readAccount({
          core,
          log
        });
        host.close();
        onSignedIn(cookies, account);
      }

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
            return finish(cookies);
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
