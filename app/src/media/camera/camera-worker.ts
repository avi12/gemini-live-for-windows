import { runCameraWorker } from "winui-svelte/web-apis/media-devices";

// winui-svelte's camera thread: Windows opens a camera only in a multithreaded apartment, which the UI
// thread is not, so getUserMedia holds the camera here
runCameraWorker();
