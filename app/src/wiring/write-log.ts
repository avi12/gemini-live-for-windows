import { log } from "@/core/log/log.ts";

// The app's log as the bare function that the parts of both threads take
export function writeLog(message: string) {
  log.write(message);
}
