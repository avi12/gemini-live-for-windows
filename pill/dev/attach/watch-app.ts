import path from "node:path";

import { startDev } from "winui-svelte/dev";

import { report } from "#dev/report.ts";
import { PILL_ROOT } from "#dev/window/module-server.ts";

const APP_ROOT = path.join(PILL_ROOT, "..", "app");

// `bun run dev` against the installed app, which Windows starts (Win+C), so nothing here launches it:
// winui-svelte's attached dev run serves the app's threads (`dev.threads` in app/winui.config.ts, with its
// Vite config from `dev.configFile` and `vite` there) over
// a named pipe and publishes them to the app's dev run file; an app started afterwards loads its
// threads from there, and a local install already running is taken over in place (a release is not: see the
// thread format in app/winui.config.ts). Ctrl+C ends the run and removes the file.
export function runWatchApp() {
  report(`the app loads its threads, the pill's included, from ${APP_ROOT}; if it isn't running, press Win+C`);
  report("saved files swap in place");
  return startDev({
    root: APP_ROOT,
    attach: true
  });
}
