import path from "node:path";
import { MessageChannel, Worker } from "node:worker_threads";

import { createWindowModuleRunner } from "winui-svelte/runner";

// This file stays beside attach.ts: the installed app finds it next to the dev marker's entry
const SERVER_MODULE = path.join(import.meta.dirname, "..", "window", "module-server-worker.ts");

// One of a package's modules (`entry`, from the package's `root`), loaded through a module server of
// the repo's source instead of from the bundle. The app's UI thread and its main thread each load
// their whole code this way, the pill's included, so that every part of a thread shares one copy of
// winui-svelte. (A pill served on its own next to a bundled UI thread has two copies, and the controls
// its components register are not the ones the window draws with.) The server runs on a thread of its
// own, since this one is about to run the window's pump or the app.
export async function loadDevModule<Exports>({ root, entry }: { root: string; entry: string }) {
  const modules = new MessageChannel();
  new Worker(SERVER_MODULE, {
    workerData: {
      modules: modules.port2,
      root
    },
    transferList: [modules.port2]
  });
  const { runner } = createWindowModuleRunner(modules.port1);
  return runner.import<Exports>(entry);
}
