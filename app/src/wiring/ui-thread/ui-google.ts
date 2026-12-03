import type { MessagePort } from "node:worker_threads";

import { appDataDir } from "@gemini-live/protocol/app-data";
import { readPillDevMarker } from "@gemini-live/protocol/pill-dev";
import { createMessagePortTransport } from "winui-svelte/state/host";

import { publishNativeHost } from "@/core/link/native-host-registration.ts";
import { createGoogleServices } from "@/google/google-services.ts";
import type { LinkPublisher } from "@/google/ports.ts";
import { serveGoogle } from "@/google/remote/google-server.ts";
import { createMedia } from "@/media/media.ts";
import { onDevSwap } from "@/wiring/dev/dev-hot-swap.ts";
import { swapDevBuilds } from "@/wiring/dev/dev-swaps.ts";
import { sealer } from "@/wiring/ui-thread/secret-sealer.ts";

// The Google account's side: its hidden Gemini and Google Home pages are WebView2 controls, so they
// are built here, on the UI thread; the main thread reaches the engine over the link. Resolves once
// the link is served, and boots the pages and the extension link in the background.
export async function startGoogle({
  port,
  bridgesDirectory,
  audioWorkerUrl,
  uiaWorkerUrl,
  screenCaptureWorkerUrl,
  cameraWorkerUrl,
  nativeHostPath,
  isDebugging,
  log
}: {
  port: MessagePort;
  bridgesDirectory: string;
  audioWorkerUrl: URL;
  uiaWorkerUrl: URL;
  screenCaptureWorkerUrl: URL;
  cameraWorkerUrl: URL;
  nativeHostPath: string;
  isDebugging: boolean;
  log: (message: string) => void;
}) {
  const logger = { write: log };
  const publisher: LinkPublisher = {
    publish: link =>
      publishNativeHost({
        link,
        hostPath: nativeHostPath
      })
  };
  const media = createMedia({
    log,
    microphoneId: () => null,
    audioWorkerUrl,
    uiaWorkerUrl,
    screenCaptureWorkerUrl,
    cameraWorkerUrl
  });
  const google = await createGoogleServices({
    dataDir: appDataDir(),
    media: media.mediaPort,
    sealer,
    linkPublisher: publisher,
    monitor: media.monitors.active(),
    log: logger,
    isDebugging,
    bridgesDir: bridgesDirectory
  });
  const { services } = google;
  const server = serveGoogle({
    transport: createMessagePortTransport({ port }),
    services,
    log: logger
  });
  // A dev hot swap: the services and the link's handlers are made again by the newest code; the pages,
  // the session link and the engines in use stay, so a Live call goes on
  onDevSwap(() => {
    server.reserve(google.rebuild());
    log(
      "dev: rebuilt the Google services and their link's handlers; the Gemini and Home pages, the extension link and a Live call in progress are kept, and run the code they were made with until the app starts again"
    );
  });
  services.warmUp().catch((error: unknown) => log(`google warm-up: ${String(error)}`));

  const devMarker = readPillDevMarker();
  if (devMarker) {
    swapDevBuilds({
      repoRoot: devMarker.repoRoot,
      target: services,
      log
    });
  }
}
