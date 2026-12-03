import type { ImageBitmap } from "winui-svelte/web-apis/images";
import { ImageCapture, installMediaDevices, MediaDevices } from "winui-svelte/web-apis/media-devices";
import type { SpawnCameraWorker } from "winui-svelte/web-apis/media-devices";

import { systemClock } from "@/media/clock.ts";
import type { Clock } from "@/media/clock.ts";
import { DETAIL_SETTINGS, fitToEdge, ScreenDetail } from "@/media/screen/capture-geometry.ts";
import { encodeRgba } from "@/media/screen/frame/jpeg-encoder.ts";

import { createCameraPump } from "./camera-pump.ts";

const CAMERA_DETAIL = ScreenDetail.LIGHT;

// The web APIs the camera goes through: getUserMedia, and ImageCapture for the frames. winui-svelte
// holds the camera on its own worker thread (Windows opens one only in a multithreaded apartment, which
// the UI thread is not), started from the app's bundled entry.
export function installCameraApis({ spawnCameraWorker }: { spawnCameraWorker: SpawnCameraWorker }) {
  return installMediaDevices({ spawnCameraWorker });
}

function mediaDevices() {
  const installed: unknown = "mediaDevices" in navigator ? navigator.mediaDevices : undefined;
  if (!(installed instanceof MediaDevices)) {
    throw new Error("installCameraApis has not run on this thread");
  }

  return installed;
}

// A camera still as a JPEG at the light detail. Through WIC, not a canvas: a canvas draws with Win2D,
// whose classes the app's process may not have registered.
function encode(bitmap: ImageBitmap) {
  const { quality, maxEdge } = DETAIL_SETTINGS[CAMERA_DETAIL];
  const { data, width, height } = bitmap.toImageData();
  return encodeRgba({
    pixels: new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
    width,
    height,
    quality,
    size: fitToEdge({
      size: {
        width,
        height
      },
      maxEdge
    })
  });
}

// The default webcam, through getUserMedia, polled into a latest-JPEG slot that `grab()` reads at once.
// Throws a DOMException when the camera cannot be opened: NotAllowedError when Windows denies the app
// the camera, NotReadableError when another app holds it exclusively, NotFoundError when there is none.
export async function openCamera({
  clock = systemClock,
  onError
}: {
  clock?: Clock;
  onError: (error: unknown) => void;
}) {
  const stream = await mediaDevices().getUserMedia({ video: true });
  const [track] = stream.getVideoTracks();
  if (track === undefined) {
    throw new Error("getUserMedia gave no video track");
  }

  const capture = new ImageCapture(track);
  const pump = createCameraPump({
    source: {
      async acquireLatest() {
        const bitmap = await capture.grabFrame();
        return {
          encode: () => encode(bitmap),
          release: () => bitmap.close()
        };
      }
    },
    clock,
    onError
  });

  return {
    grab: () => pump.latest(),
    dispose() {
      pump.stop();
      track.stop();
      return Promise.resolve();
    }
  };
}
