import { readFileSync } from "node:fs";

import { z } from "@gemini-live/protocol/zod";
import { defineConfig } from "wxt";

const ICON_SIZE_SMALL = 16;
const ICON_SIZE_MEDIUM = 48;
const ICON_SIZE_LARGE = 128;
const BUILD_ID_RADIX = 36;

const { version } = z
  .looseObject({ version: z.string() })
  .parse(JSON.parse(readFileSync(new URL("package.json", import.meta.url), "utf8")));

/**
 * The version, plus an id unique to this build: the running extension compares it with the one in
 * its folder (src/lib/self-update.ts), so every new build is noticed, a dev rebuild included.
 */
const VERSION_NAME = `${version} build ${Date.now().toString(BUILD_ID_RADIX)}`;

// WXT loads its config from the default export.
export default defineConfig({
  srcDir: "src",
  webExt: {
    disabled: true
  },
  manifest: {
    version,
    version_name: VERSION_NAME,
    name: "Gemini Live for Windows - Google session",
    description:
      "Keeps the Gemini Live desktop app signed in with this browser's Google session, and fresh as Google rotates it.",
    // Pins the extension ID to bejbkccodipbnbjeagmihnhnfadnjgeh - the only origin the app's
    // SessionLink accepts (ExtensionOrigin in src/GeminiLive/Glic/Link/SessionLink.cs). The matching
    // private key, keys/chrome.pem, signs the release .crx and never enters git.
    key: "MIIBIjANBgkqhkiG9w0BAQEFAAOCAQ8AMIIBCgKCAQEAoYHf3ztGQprPgVj6UIc1aLr+xPvyEqlhvdtvGrDWGbBMu6xqSN0pq0DBAKZstX5nPc/xu0dmYbugMlTE6wqq0LkbtzPkJl9tMaZvu2nKEPAryQKKutQIhNeA7BJfHzN6IgZgDXEM3uAKLzE5QAsAKBDaJ26gI6HsIjBimOG59dsNed8+Ef0/SIfnuOZp/PRtcCrnJ8Sbj7ONWlITX0ywn7WXMl/uizmFxp2CEC1RKyv+2p+PqgwdDxo8q866h5lGOzNC3o2lq0El3N/+XIcSX77Rn3bRhTZ6Uc5E5xf3iYjg0TPGiQAk/QZoFQ84KTTAT19XsgSmUjwiapUAGm8bVQIDAQAB",
    // nativeMessaging: the app's native host (com.avi12.gemini_live) hands out the link's port and
    // token, wherever the browser installed this extension from.
    // storage and management: an install keeps its id and claim, and turns itself off once the user
    // has added the extension to another browser (src/lib/instance.ts).
    permissions: ["cookies", "alarms", "nativeMessaging", "storage", "management"],
    // Both schemes: Chrome derives a cookie's access URL from its Secure flag, so cookies.getAll
    // only returns Google's non-Secure session cookies (SID, HSID, APISID) with an http:// grant.
    // An https-only grant silently drops them and the jar signs the app in as signed-out.
    host_permissions: ["*://*.google.com/*"],
    icons: {
      [ICON_SIZE_SMALL]: "icon/16.png",
      [ICON_SIZE_MEDIUM]: "icon/48.png",
      [ICON_SIZE_LARGE]: "icon/128.png"
    }
  }
});
