import { readFileSync, statSync, writeFileSync } from "node:fs";
import path from "node:path";

import { appDataDir } from "@gemini-live/protocol/app-data";

import { LOG_FILE } from "@/core/log/log.ts";

const MILLISECONDS_PER_SECOND = 1000;
const SECONDS_PER_MINUTE = 60;
const SECONDS_PER_HOUR = 3600;
const SECONDS_PER_DAY = 86_400;
const MINUTES_PER_PRUNE = 10;
const PRUNE_EVERY_MS = MINUTES_PER_PRUNE * SECONDS_PER_MINUTE * MILLISECONDS_PER_SECOND;
const KEPT_SECONDS = SECONDS_PER_HOUR;

// A line starts with its time of day: 14:03:22.481
const STAMP = /^(\d{2}):(\d{2}):(\d{2})\.\d{3} /;

function secondsOfDay(date: Date) {
  return date.getHours() * SECONDS_PER_HOUR + date.getMinutes() * SECONDS_PER_MINUTE + date.getSeconds();
}

// How long ago a line's time of day was, going back from now (a line from before midnight is still found)
function ageOf({ line, nowSeconds }: { line: string; nowSeconds: number }) {
  const match = STAMP.exec(line);
  if (!match) {
    return undefined;
  }

  const [, hours, minutes, seconds] = match;
  const lineSeconds = Number(hours) * SECONDS_PER_HOUR + Number(minutes) * SECONDS_PER_MINUTE + Number(seconds);
  return (nowSeconds - lineSeconds + SECONDS_PER_DAY) % SECONDS_PER_DAY;
}

// Keeps the log to the past hour: a line carries only its time of day, so a log not written to for
// an hour is dropped whole (its times could be of any day), and otherwise the lines older than an hour are.
// A line with no time (the rest of an error) goes with the line before it. Returns whether it rewrote the file.
export function pruneLog({
  dir = appDataDir(),
  now = new Date()
}: {
  dir?: string;
  now?: Date;
} = {}) {
  const file = path.join(dir, LOG_FILE);
  try {
    const isStale = now.getTime() - statSync(file).mtimeMs > KEPT_SECONDS * MILLISECONDS_PER_SECOND;
    if (isStale) {
      writeFileSync(file, "");
      return true;
    }

    const nowSeconds = secondsOfDay(now);
    let isKept = true;
    const kept = readFileSync(file, "utf8")
      .split("\r\n")
      .filter(line => {
        const age = ageOf({
          line,
          nowSeconds
        });
        if (age !== undefined) {
          isKept = age <= KEPT_SECONDS;
        }

        return isKept;
      });
    const text = kept.join("\r\n");
    if (text.length === readFileSync(file, "utf8").length) {
      return false;
    }

    writeFileSync(file, text);
    return true;
  } catch {
    // Never takes the app down, like the log itself
    return false;
  }
}

// Prunes now and then every ten minutes, for as long as the app runs
export function keepLogToAnHour() {
  pruneLog();
  setInterval(() => pruneLog(), PRUNE_EVERY_MS).unref();
}
