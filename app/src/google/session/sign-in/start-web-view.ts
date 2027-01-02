import type { WebView2 } from "winui-svelte/bindings/microsoft/ui/xaml/controls/WebView2";
import { createWebView2Environment, startWebView2 } from "winui-svelte/messaging/web-view2";

import { log as debugLog } from "@/core/log/log.ts";

// Port 0: Chromium picks a free port, so debugging never collides with another app's
const DEBUG_ARGUMENT = "--remote-debugging-port=0";

/** Starts the sign-in window's browser on its own profile folder. */
export async function startGoogleWebView({
  control,
  profileDir,
  isDebugging,
  name
}: {
  control: WebView2;
  profileDir: string;
  isDebugging: boolean;
  name: string;
}) {
  // The library's start explains a failure (a profile folder another browser process holds, a
  // runtime that is missing) where the bare control only leaves a null core behind
  const environment = await createWebView2Environment({
    userDataFolder: profileDir,
    additionalBrowserArguments: debugLog.isDebugPortEnabled ? [DEBUG_ARGUMENT] : []
  });
  await startWebView2({
    control,
    environment
  });
  const core = control.coreWebView2;
  if (!core) {
    throw new Error(`${name}: the browser started without a page (environment in ${environment.userDataFolder})`);
  }

  core.settings.areDevToolsEnabled = isDebugging;
  core.settings.isStatusBarEnabled = false;
  return {
    core,
    environment
  };
}
