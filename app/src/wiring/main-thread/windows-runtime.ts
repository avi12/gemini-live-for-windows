import { isRuntimeFromPackage, WINDOWS_APP_SDK_VERSION } from "@gemini-live/protocol/windows-app-sdk";
import { restartAfterCrash } from "winui-svelte/app";
import { initWindowsAppSdk } from "winui-svelte/bootstrap";

import { log } from "@/core/log/log.ts";
import { RECOVERED_ARGUMENT } from "@/entry/activation/activation.ts";
import { errorMessage } from "@/lib/error-message.ts";

export function startWindowsAppSdk({ isPackaged }: { isPackaged: boolean }) {
  try {
    initWindowsAppSdk({
      ...WINDOWS_APP_SDK_VERSION,
      // Every WebView2 here names its own profile folder; the variable would send them all to one
      // folder, where the second browser with other options never starts
      webViewUserDataFolder: false
    });
  } catch (error) {
    if (
      !isRuntimeFromPackage({
        error,
        isPackaged
      })
    ) {
      throw error;
    }
  }
}

// After a crash, a hang or an update, Windows offers to start the app again, as a recovered copy
// that comes up without a conversation. Failing to register only costs that offer.
export function registerCrashRestart() {
  try {
    restartAfterCrash({ arguments: [RECOVERED_ARGUMENT] });
  } catch (error) {
    log.write(`restart after a crash: ${errorMessage(error)}`);
  }
}
