import type { WebView2 } from "winui-svelte/bindings/microsoft/ui/xaml/controls/WebView2";
import { createWebView2Environment, startWebView2 } from "winui-svelte/messaging/web-view2";

import { log as debugLog } from "@/core/log/log.ts";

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

// The one start of every Google page, the hidden hosts and the sign-in window: they must ask for the
// same environment (profile folder and arguments, the debug port included) or WebView2 refuses the
// second one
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
    additionalBrowserArguments: debugLog.isDebugPortEnabled
      ? [...CHROMIUM_ARGUMENTS, DEBUG_ARGUMENT]
      : CHROMIUM_ARGUMENTS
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
