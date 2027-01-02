import type { MediaPort, WebcamPort } from "@/google/ports.ts";

import type { ScreenTextReader } from "./screen-text/screen-text.ts";
import type { EncodedFrame } from "./screen/screen-capture.ts";

export interface CameraHandle {
  grab(): EncodedFrame | undefined;
  dispose(): Promise<void>;
}

// What the Google engine shares beyond the picture of the screen: the words on it, and the camera
export function createMediaPort({
  screenText,
  openCamera
}: {
  screenText: ScreenTextReader;
  openCamera: () => Promise<CameraHandle>;
}) {
  return {
    readScreenText: monitor => screenText.read(monitor),
    async openWebcam() {
      const camera = await openCamera();
      return {
        grab: () => camera.grab(),
        dispose: () => camera.dispose()
      } satisfies WebcamPort;
    }
  } satisfies MediaPort;
}
