import { defineMessaging } from "@gemini-live/messaging";

import { log } from "@/core/log/log.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { noop } from "@/lib/noop.ts";
import { createInFlight } from "@/lib/state/in-flight.ts";
import { createLoopback } from "@/lib/transport/loopback-transport.ts";

import type { AppRelease } from "./app-release.ts";
import { latestRelease } from "./release/release-feed.ts";
import { downloadRelease, installRelease } from "./release/update-installer.ts";
import { UpdateMessage } from "./update-protocol.ts";
import type { UpdateProtocolMap } from "./update-protocol.ts";
import { compareVersions } from "./version/version.ts";

export const UpdateCheck = {
  // Not looked: unpackaged, or the user turned updates off
  SKIPPED: "Skipped",
  UP_TO_DATE: "UpToDate",
  // A newer release is downloaded and checked, ready to install
  READY: "Ready",
  // GitHub couldn't be reached, or the download was damaged
  FAILED: "Failed"
} as const;
export type UpdateCheck = (typeof UpdateCheck)[keyof typeof UpdateCheck];

const NOTIFY_TIMEOUT_MS = 1000;
const HOURS_BETWEEN_CHECKS = 6;
const MS_PER_HOUR = 3_600_000;
export const UPDATE_INTERVAL_MS = HOURS_BETWEEN_CHECKS * MS_PER_HOUR;

interface ScheduleOptions {
  work: () => void;
  delayMs: number;
}

interface UpdateCheckerDependencies {
  // The running package's version, or undefined when run unpackaged (nothing to update)
  installed: string | undefined;
  isCheckEnabled: () => boolean;
  findLatest?: () => Promise<AppRelease | undefined>;
  download?: (release: AppRelease, options: { throwIfStopped: () => void }) => Promise<string | undefined>;
  install?: (filePath: string) => void;
  writeLog?: (message: string) => void;
  schedule?: (options: ScheduleOptions) => () => void;
}

function scheduleWithTimer({ work, delayMs }: { work: () => void; delayMs: number }) {
  const timer = setInterval(work, delayMs);
  timer.unref();
  return () => clearInterval(timer);
}

function createUpdateEvents() {
  const channel = createLoopback();
  return {
    sender: defineMessaging<UpdateProtocolMap>(channel.first, { timeoutMs: NOTIFY_TIMEOUT_MS }),
    // Listeners subscribe here: events.onMessage(UpdateMessage.READY_CHANGED, ...)
    events: defineMessaging<UpdateProtocolMap>(channel.second, { timeoutMs: NOTIFY_TIMEOUT_MS })
  };
}

async function findNewer({
  installed,
  findLatest,
  writeLog
}: {
  installed: string;
  findLatest: () => Promise<AppRelease | undefined>;
  writeLog: (message: string) => void;
}) {
  const latest = await findLatest();
  writeLog(`update check: installed ${installed}, latest ${latest?.version ?? "none"}`);

  if (!latest) {
    return undefined;
  }

  const isNewer =
    compareVersions({
      left: latest.version,
      right: installed
    }) > 0;
  return isNewer ? latest : undefined;
}

// Updates were turned off while a check was under way that nobody waits for
class CheckStoppedError extends Error {
  constructor() {
    super("stopped, as updates were turned off");
    this.name = "CheckStoppedError";
  }
}

// A release and its checked file: only ever had together
interface DownloadedUpdate {
  release: AppRelease;
  filePath: string;
}

// Knows whether a newer release than the running package is on GitHub, and has it downloaded and
// checked by the time it says so. It looks at start and every few hours after, unless the user
// turned updates off, which also stops every connection it makes, the one under way with it.
export function createUpdateChecker({
  installed,
  isCheckEnabled,
  findLatest = () => latestRelease(),
  download = (release, { throwIfStopped: beforeEachPiece }) =>
    downloadRelease({
      release,
      throwIfStopped: beforeEachPiece
    }),
  install = installRelease,
  writeLog = message => log.write(message),
  schedule = scheduleWithTimer
}: UpdateCheckerDependencies) {
  // What can be installed now. It stays so while a later check runs
  let downloaded: DownloadedUpdate | undefined;
  // Whoever pressed "Check for updates" and has no answer yet
  let peopleWaiting = 0;
  // Two checks at once would download over each other, so whoever asks meanwhile shares the one under way
  const checking = createInFlight(look);
  const { sender, events } = createUpdateEvents();

  function isWanted() {
    return peopleWaiting > 0 || isCheckEnabled();
  }

  // Asked before everything a check goes on to, as updates may be turned off at any moment of it
  function throwIfStopped() {
    if (!isWanted()) {
      throw new CheckStoppedError();
    }
  }

  function offer(next: DownloadedUpdate | undefined) {
    downloaded = next;
    sender.sendMessage(UpdateMessage.READY_CHANGED, next?.release ?? null).catch(noop);
  }

  async function prepare(release: AppRelease) {
    let filePath: string | undefined;
    try {
      filePath = await download(release, { throwIfStopped });
    } finally {
      // The very package on offer is only fetched again once its file is gone or damaged. The version
      // published again as another package leaves the one on offer whole
      const isOnOffer = downloaded?.release.version === release.version && downloaded.release.sha256 === release.sha256;
      const isFileLost = filePath === undefined && isOnOffer;
      if (isFileLost) {
        offer(undefined);
      }
    }

    if (filePath === undefined) {
      return UpdateCheck.FAILED;
    }

    throwIfStopped();
    offer({
      release,
      filePath
    });
    return UpdateCheck.READY;
  }

  async function look() {
    const isOff = !installed || !isWanted();
    if (isOff) {
      return UpdateCheck.SKIPPED;
    }

    try {
      const newer = await findNewer({
        installed,
        findLatest,
        writeLog
      });
      throwIfStopped();

      if (newer) {
        return await prepare(newer);
      }

      // One offered before was withdrawn
      if (downloaded) {
        offer(undefined);
      }

      return UpdateCheck.UP_TO_DATE;
    } catch (error) {
      const isStopped = error instanceof CheckStoppedError;
      if (isStopped) {
        writeLog(`update check: ${error.message}`);
        return UpdateCheck.SKIPPED;
      }

      writeLog(`update check failed: ${errorMessage(error)}`);
      return UpdateCheck.FAILED;
    }
  }

  // The check under way was already stopping as this one joined it, and by now one is wanted again
  function isOwedALook(result: UpdateCheck) {
    const isSkipped = result === UpdateCheck.SKIPPED;
    return isSkipped && Boolean(installed) && isWanted();
  }

  async function answer() {
    let result = await checking.ask();
    while (isOwedALook(result)) {
      result = await checking.ask();
    }

    return result;
  }

  async function check({ isManual }: { isManual: boolean }) {
    if (!isManual) {
      return answer();
    }

    peopleWaiting += 1;
    try {
      return await answer();
    } finally {
      peopleWaiting -= 1;
    }
  }

  // Looks now, then again every few hours; the returned function stops it
  function watch() {
    void check({ isManual: false });
    return schedule({
      work() {
        void check({ isManual: false });
      },
      delayMs: UPDATE_INTERVAL_MS
    });
  }

  // Opens the downloaded package in App Installer; false when none is ready
  function installReady() {
    if (!downloaded) {
      return false;
    }

    install(downloaded.filePath);
    return true;
  }

  return {
    check,
    watch,
    install: installReady,
    events,
    get ready() {
      return downloaded?.release;
    }
  };
}

export type UpdateChecker = ReturnType<typeof createUpdateChecker>;
