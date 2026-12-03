import { Worker } from "node:worker_threads";

import { createUiaWorker } from "winui-svelte/automation";

import type { Monitor } from "@/contracts/monitor.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { createAudioDuplex } from "./audio/audio-duplex.ts";
import { createAudioWorkerLink } from "./audio/worker/audio-worker-link.ts";
import { installCameraApis, openCamera } from "./camera/camera.ts";
import { systemClock } from "./clock.ts";
import { createDisplayNative } from "./display/display-native.ts";
import { createMonitors, watchDisplays } from "./display/monitors.ts";
import { createMediaPort } from "./media-port.ts";
import { readForegroundWindow } from "./screen-text/foreground-window.ts";
import { createOcrScreenTextReader, createUiaScreenTextReader } from "./screen-text/screen-text.ts";
import { createScreenSource } from "./screen/screen-source.ts";
import { createScreenCaptureWorker } from "./screen/worker/screen-capture-worker-link.ts";

// The real devices behind every consumer's port, built once. The process must already be per-monitor DPI
// aware (ensureDpiAware, first thing on the main thread) and the WinRT runtime initialised on this thread.
export function createMedia({
  log,
  microphoneId,
  audioWorkerUrl,
  uiaWorkerUrl,
  screenCaptureWorkerUrl,
  cameraWorkerUrl,
  ownProcessId = process.pid
}: {
  log: (message: string) => void;
  // The Windows device id the pill's microphone picker chose, or null for the default microphone
  microphoneId: () => string | null;
  // The bundled audio worker's file; each conversation's audio thread starts from it
  audioWorkerUrl: URL;
  // The bundled UI Automation worker's file; screen text is read on its thread
  uiaWorkerUrl: URL;
  // The bundled screen capture worker's file; every screen grab, its JPEG encode and the OCR fallback's
  // text recognition run on its thread
  screenCaptureWorkerUrl: URL;
  // The bundled camera worker's file; winui-svelte holds the webcam on its thread
  cameraWorkerUrl: URL;
  ownProcessId?: number;
}) {
  const uninstallCameraApis = installCameraApis({
    spawnCameraWorker: start => new Worker(cameraWorkerUrl, start)
  });
  const native = createDisplayNative();
  const monitors = createMonitors({ native });
  const screenCapture = createScreenCaptureWorker({
    spawn: () => new Worker(screenCaptureWorkerUrl),
    log
  });
  const foreground = {
    foregroundWindow: readForegroundWindow,
    foregroundDisplayName: native.foregroundDisplayName,
    ownProcessId
  };
  const uiaWorker = createUiaWorker({ spawn: () => new Worker(uiaWorkerUrl) });
  const screenText = createUiaScreenTextReader({
    ...foreground,
    readText: ({ hwnd, excludeProcessId }) =>
      uiaWorker.readText({
        target: {
          hwnd
        },
        excludeProcessId
      }),
    fallback: createOcrScreenTextReader({
      ...foreground,
      grab: request => screenCapture.grab(request),
      readLines: request => screenCapture.readLines(request)
    }),
    log
  });

  return {
    monitors,
    screenSource: createScreenSource({ screenCapture }),
    mediaPort: createMediaPort({
      screenCapture,
      screenText,
      openCamera: () =>
        openCamera({
          onError: error => log(`camera: ${errorMessage(error)}`)
        })
    }),
    // One per conversation: it owns a worker thread, which `dispose()` ends
    createAudioDuplex: () =>
      createAudioDuplex({
        link: createAudioWorkerLink({ workerUrl: audioWorkerUrl }),
        microphoneId
      }),
    onDisplaysChanged: (listener: (current: Monitor[]) => void) =>
      watchDisplays({
        monitors,
        clock: systemClock,
        onChange: listener
      }),
    dispose() {
      uiaWorker.close();
      screenCapture.dispose();
      uninstallCameraApis();
    }
  };
}

export type Media = ReturnType<typeof createMedia>;
