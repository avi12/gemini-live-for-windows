import { mountPill } from "@gemini-live/pill/mount";
import type { MountedPill } from "@gemini-live/pill/mount";
import { startTimer } from "winui-svelte/window";
import { bringWindowToFront, trackForeground } from "winui-svelte/window/foreground";

import { log } from "@/core/log/log.ts";
import { keepRunningOnUnhandledErrors } from "@/core/log/unhandled-errors.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { noop } from "@/lib/noop.ts";
import { reassertTopmost } from "@/pill/host/window/topmost.ts";
import { serveWindowAbilities } from "@/pill/host/window/window-abilities.ts";
import type { PillWindowSurface } from "@/pill/host/window/window-abilities.ts";
import { clipWindow } from "@/pill/host/window/window-clip.ts";
import { keepSurroundClear } from "@/pill/host/window/window-surround.svelte.ts";
import { onDevSwap } from "@/wiring/dev/dev-hot-swap.ts";
import { startKeyTriggers } from "@/wiring/ui-thread/ui-entry.ts";
import { startGoogle } from "@/wiring/ui-thread/ui-google.ts";
import { startOverlayWindows } from "@/wiring/ui-thread/ui-overlays.ts";
import type { UiWorkerData } from "@/wiring/ui-thread/ui-worker-data.ts";

function writeLog(message: string) {
  log.write(message);
}

// The pill's window in physical pixels, for the abilities the controller asks of it
function surfaceOf(window: ReturnType<MountedPill["window"]>) {
  if (!window) {
    return undefined;
  }

  const { appWindow } = window;
  return {
    hwnd: appWindow.id.value,
    position: () => appWindow.position,
    moveTo: position => appWindow.move(position)
  } satisfies PillWindowSurface;
}

async function attempt({ name, work }: { name: string; work: () => Promise<void> }) {
  try {
    await work();
  } catch (error) {
    writeLog(`${name} failed to start: ${errorMessage(error)}`);
  }
}

const PILL_WINDOW_POLL_MILLISECONDS = 100;

// The pill's window exists a moment after the pump starts; once it does, the white around its drawing
// is made clear
function keepPillSurroundClear(pill: MountedPill) {
  const stopPolling = startTimer({
    milliseconds: PILL_WINDOW_POLL_MILLISECONDS,
    isRepeating: true,
    onTick() {
      const handle = pill.window();
      const isOpen = handle !== undefined;
      if (!isOpen) {
        return;
      }

      stopPolling();
      keepSurroundClear(handle);
    }
  });
}

// Another app's topmost window opened or brought forward later sits above the pill's, so each change of
// the window in front puts the pill back on top
function keepPillOnTop(pill: MountedPill) {
  trackForeground({
    onChanged() {
      const handle = pill.window();
      if (handle) {
        reassertTopmost(handle.presenter);
      }
    }
  });
}

// The pill window's abilities, served again by the newest code after each dev hot swap; the window and
// the foreground it remembers stay
function serveAbilitiesAcrossSwaps(pill: MountedPill) {
  const memory = trackForeground();
  function serve() {
    return serveWindowAbilities({
      link: pill.messaging,
      surface: () => surfaceOf(pill.window()),
      memory,
      bringToFrontOf: bringWindowToFront,
      clipWindow,
      log: writeLog
    });
  }

  const live: ServedAbilities = { stop: serve() };
  onDevSwap(() =>
    serveAbilitiesAgain({
      live,
      serve
    })
  );
}

interface ServedAbilities {
  stop: () => void;
}

// The older code lets go first, as each message takes one handler; a serve that fails (a file saved half
// way) is logged and tried again on the next save. A top-level function, so a swap replaces it too.
function serveAbilitiesAgain({ live, serve }: { live: ServedAbilities; serve: () => () => void }) {
  live.stop();
  live.stop = noop;
  try {
    live.stop = serve();
  } catch (error) {
    writeLog(`dev: the window's abilities could not be served, until the next save: ${errorMessage(error)}`);
  }
}

// Everything that has to live on the thread of the windows, started once the pump runs. One part
// failing to start is logged and leaves the others up.
function startUiServices({ pill, data }: { pill: MountedPill; data: UiWorkerData }) {
  keepPillSurroundClear(pill);
  keepPillOnTop(pill);
  serveAbilitiesAcrossSwaps(pill);
  void attempt({
    name: "the Copilot key",
    work: () => Promise.resolve(startKeyTriggers({ port: data.ports.entry }))
  });
  void attempt({
    name: "the overlays",
    work: () =>
      startOverlayWindows({
        port: data.ports.overlays,
        log: writeLog
      })
  });
  void attempt({
    name: "the Google pages",
    work: () =>
      startGoogle({
        port: data.ports.google,
        bridgesDirectory: data.bridgesDirectory,
        audioWorkerUrl: new URL(data.audioWorkerUrl),
        uiaWorkerUrl: new URL(data.uiaWorkerUrl),
        screenCaptureWorkerUrl: new URL(data.screenCaptureWorkerUrl),
        cameraWorkerUrl: new URL(data.cameraWorkerUrl),
        nativeHostPath: data.nativeHostPath,
        isDebugging: data.isDebugging,
        log: writeLog
      })
  });
}

// The UI-thread worker's whole job: the pill window, and what else needs this thread
export async function startUi(data: UiWorkerData) {
  keepRunningOnUnhandledErrors();
  await mountPill({
    port: data.ports.pill,
    // The fold clips the window on this thread, at once: through the main thread an unfold waited
    // most of a second before it could start
    clipWindow,
    onStart: pill =>
      startUiServices({
        pill,
        data
      })
  });
}
