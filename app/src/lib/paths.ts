import operatingSystem from "node:os";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

const BROWSER_FOLDER = ".gemini-live";

// Google's Lens text models (hebr.tflite and its label map), which the user copies from their own
// phone; nothing here ships or fetches them
export function lensModelsDir({ env = process.env }: { env?: NodeJS.ProcessEnv } = {}) {
  return path.join(appDataDir({ env }), "lens-models");
}

// Not under AppData, so an MSIX install doesn't virtualize it away from the browser
export function browserDir() {
  return path.join(operatingSystem.homedir(), BROWSER_FOLDER);
}
