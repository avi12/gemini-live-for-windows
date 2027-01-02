import { errorMessage } from "@/lib/error-message.ts";
import { createQueue } from "@/lib/state/queue.ts";
import type { ScreenSource, ScreenTarget } from "@/live/ports.ts";

import type { Logger, MediaPort, WebcamPort } from "./ports.ts";

/** What Gemini sees: the shared display, or the webcam in its place. */
export function createSharedView({ media, screen, log }: { media: MediaPort; screen: ScreenSource; log: Logger }) {
  let camera: WebcamPort | undefined;
  let isClosed = false;
  // A camera takes a moment to open, so a switch asked for meanwhile waits: none is opened twice or left on
  const changes = createQueue();

  async function closeCamera() {
    const old = camera;
    camera = undefined;
    await old?.dispose();
  }

  async function openCamera() {
    try {
      const opened = await media.openWebcam();
      // The conversation ended meanwhile, and nobody waits for this camera: it goes off again right here
      if (isClosed) {
        await opened.dispose();
        return false;
      }

      camera = opened;
      log.write("google: sharing the camera");
      return true;
    } catch (error) {
      log.write(`camera unavailable: ${errorMessage(error)}`);
      return false;
    }
  }

  async function share(isCameraWanted: boolean) {
    if (isClosed) {
      return false;
    }

    const isUnchanged = isCameraWanted === (camera !== undefined);
    if (isUnchanged) {
      return true;
    }

    if (isCameraWanted) {
      return openCamera();
    }

    await closeCamera();
    log.write("google: sharing the screen");
    return true;
  }

  const source: ScreenSource = {
    async capture(target) {
      if (!camera) {
        return screen.capture(target);
      }

      const frame = camera.grab();
      if (!frame) {
        throw new Error("the camera has no picture yet");
      }

      return frame.jpeg;
    }
  };

  return {
    source,
    get isUsingCamera() {
      return camera !== undefined;
    },
    /** Shares the webcam or the screen; false when the camera would not open, which leaves the screen. */
    useCamera: (isOn: boolean) => changes.run(() => share(isOn)),
    // The words of the window on the shared display. None while the camera is shared, or while Gemini
    // sees only a circled region: the whole window's text would pull it off that.
    async read({ monitor, region }: ScreenTarget) {
      const isOffScreen = camera !== undefined || region !== undefined;
      if (isOffScreen) {
        return null;
      }

      try {
        return (await media.readScreenText(monitor)) ?? null;
      } catch (error) {
        log.write(`screen text failed: ${errorMessage(error)}`);
        return null;
      }
    },
    /**
     * Ends the sharing. It waits for no camera that is still opening, since one whose driver never answers
     * would keep the next conversation from starting: whoever opens that one turns it off once it comes.
     */
    close() {
      isClosed = true;
      return closeCamera();
    }
  };
}

export type SharedView = ReturnType<typeof createSharedView>;
