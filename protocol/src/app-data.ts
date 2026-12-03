import operatingSystem from "node:os";
import path from "node:path";

const APP_DATA_FOLDER = "GeminiLive";

/** The app's data folder (%LOCALAPPDATA%\GeminiLive), which the dev tools find it by as well. */
export function appDataDir({ env = process.env }: { env?: NodeJS.ProcessEnv } = {}) {
  const base = env["LOCALAPPDATA"] ?? path.join(operatingSystem.homedir(), "AppData", "Local");
  return path.join(base, APP_DATA_FOLDER);
}
