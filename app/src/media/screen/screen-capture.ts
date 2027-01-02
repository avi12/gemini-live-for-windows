import type { Monitor, Region } from "@/contracts/monitor.ts";
import { createQueue } from "@/lib/state/queue.ts";

import { DETAIL_SETTINGS, fitToEdge, screenArea } from "./capture-geometry.ts";
import type { PixelRect, PixelSize, ScreenDetail } from "./capture-geometry.ts";
import { createGdiCapturer } from "./frame/gdi-capture.ts";
import type { CapturedPixels } from "./frame/gdi-capture.ts";
import { createJpegEncoder } from "./frame/jpeg-encoder.ts";
import type { EncodedFrame, EncodeRequest } from "./frame/jpeg-encoder.ts";
import { maskSpans } from "./mask/frame-mask.ts";
import { paintNativeSpans } from "./mask/paint-native.ts";

export type { EncodedFrame };

export interface GrabRequest {
  monitor: Monitor;
  region?: Region | undefined;
  detail: ScreenDetail;
  // Rectangles of the virtual screen (physical pixels) painted out of the frame: our own windows
  masks?: readonly PixelRect[] | undefined;
}

// What every caller holds: the in-thread capture below, or the worker thread's (screen-capture-worker-link.ts)
export interface ScreenCapture {
  grab(request: GrabRequest): Promise<EncodedFrame>;
  dispose(): void;
}

interface CaptureRequest {
  area: PixelRect;
  size: PixelSize;
}

export interface PixelGrabber {
  capture(request: CaptureRequest): CapturedPixels;
  dispose(): void;
}

export interface FrameEncoder {
  encode(request: EncodeRequest): Promise<EncodedFrame>;
}

async function captureArea({
  grabber,
  encoder,
  monitor,
  region,
  detail,
  masks = []
}: {
  grabber: PixelGrabber;
  encoder: FrameEncoder;
  monitor: Monitor;
  region: Region | undefined;
  detail: ScreenDetail;
  masks?: readonly PixelRect[] | undefined;
}) {
  const area =
    screenArea({
      monitor,
      region
    }) ??
    screenArea({
      monitor,
      region: undefined
    });
  const isAreaMissing = area === undefined;
  if (isAreaMissing) {
    throw new RangeError(`Display ${monitor.deviceName} has no area to capture`);
  }

  const { maxEdge, quality } = DETAIL_SETTINGS[detail];
  const size = fitToEdge({
    size: area,
    maxEdge
  });
  const pixels = grabber.capture({
    area,
    size
  });
  paintNativeSpans({
    address: pixels.address,
    spans: maskSpans({
      masks,
      area,
      size
    })
  });
  return encoder.encode({
    pixels,
    quality
  });
}

// One JPEG still of a display, or of `region` of it (in the display's own physical pixels), through the
// one encoder every screen frame goes through. A region that lies outside the display gives the whole
// display. Grabs run one after another: the capture buffer is reused, so the next grab must not start
// until the previous frame is encoded.
export function createScreenCapture({
  grabber = createGdiCapturer(),
  encoder = createJpegEncoder()
}: {
  grabber?: PixelGrabber;
  encoder?: FrameEncoder;
} = {}) {
  const grabs = createQueue();

  function grab(request: GrabRequest) {
    return grabs.run(() =>
      captureArea({
        grabber,
        encoder,
        region: undefined,
        ...request
      })
    );
  }

  function dispose() {
    grabber.dispose();
  }

  return {
    grab,
    dispose
  } satisfies ScreenCapture;
}
