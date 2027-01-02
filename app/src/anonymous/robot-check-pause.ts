// Google's robot check on a connection lasts hours, and every further request may prolong it, so once it
// is seen no-account Live makes no request until the pause is over; the pill offers the other ways
// meanwhile. Kept in memory: a restarted app tries once more.
const PAUSE_MS = 3 * 60 * 60 * 1000;

let pausedUntil = 0;

export function pauseForRobotCheck(now = Date.now()) {
  pausedUntil = now + PAUSE_MS;
}

export function isPausedForRobotCheck(now = Date.now()) {
  return now < pausedUntil;
}

export function resetRobotCheckPause() {
  pausedUntil = 0;
}
