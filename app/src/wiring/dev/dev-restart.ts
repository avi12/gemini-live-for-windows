import fileSystem from "node:fs";
import path from "node:path";

import { PILL_DEV_MARKER_FILE, pillDevMarkerPath, readPillDevMarker } from "@gemini-live/protocol/pill-dev";

// Which `bun run dev` serves the code, if any: its process id
function devServer() {
  return readPillDevMarker()?.pid;
}

// `bun run dev` starting or stopping switches where the app's code comes from (the repo's module server
// or the bundle), so the window ends and the app starts again from the other source
// (worker-supervisor.ts). Only a real switch counts: the folder watch also reports the marker being
// read or rewritten, which leaves the same dev server in charge. A saved file never restarts it: the
// module server swaps it in place (wiring/dev/dev-hot-swap.ts).
export function restartOnDevMarkerChange({
  endWindow,
  log
}: {
  endWindow: () => void;
  log: (message: string) => void;
}) {
  const markerPath = pillDevMarkerPath();
  fileSystem.mkdirSync(path.dirname(markerPath), { recursive: true });
  const servedBy = devServer();
  const watcher = fileSystem.watch(path.dirname(markerPath), (_, fileName) => {
    const isMarker = fileName === PILL_DEV_MARKER_FILE;
    if (!isMarker) {
      return;
    }

    const isSameSource = devServer() === servedBy;
    if (isSameSource) {
      return;
    }

    log("dev: `bun run dev` started or stopped, which switches the code source; restarting the window");
    watcher.close();
    endWindow();
  });
  return () => watcher.close();
}
