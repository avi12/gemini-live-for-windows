import { existsSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const UI_WORKER_FILE = "window.js";
const AUDIO_WORKER_FILE = "audio-worker.js";
const UIA_WORKER_FILE = "uia-worker.js";
const SCREEN_CAPTURE_WORKER_FILE = "screen-capture-worker.js";
const CAMERA_WORKER_FILE = "camera-worker.js";

// The folder the build ships into, seen from the entry: the entry itself sits in it once bundled, and
// beside it (app/dist) when it runs from source
export function shippedDirectory({ entryDirectory }: { entryDirectory: string }) {
  const isBundled = existsSync(path.join(entryDirectory, UI_WORKER_FILE));
  return isBundled ? entryDirectory : path.join(entryDirectory, "..", "dist");
}

// Where the build puts what the app reads at run time, all beside the entry in the package layout
export function shippedFiles({ directory }: { directory: string }) {
  return {
    uiWorker: path.join(directory, UI_WORKER_FILE),
    audioWorkerUrl: pathToFileURL(path.join(directory, AUDIO_WORKER_FILE)),
    uiaWorkerUrl: pathToFileURL(path.join(directory, UIA_WORKER_FILE)),
    screenCaptureWorkerUrl: pathToFileURL(path.join(directory, SCREEN_CAPTURE_WORKER_FILE)),
    cameraWorkerUrl: pathToFileURL(path.join(directory, CAMERA_WORKER_FILE))
  };
}

export type ShippedFiles = ReturnType<typeof shippedFiles>;
