// Manual live spike: proves the CDP route end-to-end against the real installed browser.
// Not part of the test suite (needs a real Chromium install); run with:
//   node --import ./test-alias.ts src/google/session/browser-read/browser-cookie-source.manual.ts
import { errorMessage } from "@/lib/error-message.ts";

import { resolveCookieBrowser } from "./browser-choice.ts";
import { readBrowserCookies } from "./browser-cookie-source.ts";

for (const choice of ["Chrome", "Edge"] as const) {
  const chosen = await resolveCookieBrowser({ choice });
  console.log(choice, "resolved:", chosen);

  if (!chosen) {
    continue;
  }

  const started = Date.now();
  try {
    const cookies = await readBrowserCookies(chosen);
    console.log(
      `${choice}: read ${cookies.length} auth cookies in ${Date.now() - started}ms:`,
      cookies.map(cookie => cookie.name)
    );
  } catch (error) {
    console.log(`${choice}: failed in ${Date.now() - started}ms:`, errorMessage(error));
  }
}
