import operatingSystem from "node:os";
import path from "node:path";

const APP_DATA_FOLDER = "GeminiLive";
const HOME_FOLDER = ".gemini-live";

/** A folder in the user's home, outside AppData, so an MSIX install doesn't virtualize it away. */
export function homeDataDir() {
  return path.join(operatingSystem.homedir(), HOME_FOLDER);
}

/** The app's data folder (%LOCALAPPDATA%\GeminiLive), which the dev tools find it by as well. */
export function appDataDir({ env = process.env }: { env?: NodeJS.ProcessEnv } = {}) {
  const base = env["LOCALAPPDATA"] ?? path.join(operatingSystem.homedir(), "AppData", "Local");
  return path.join(base, APP_DATA_FOLDER);
}
