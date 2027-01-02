import type { MessagePort } from "node:worker_threads";

import type { PillAction, WindowProtocol } from "@gemini-live/protocol/view";
import { mountControl } from "winui-svelte";
import { createHostChannel, createMessagePortTransport, type HostChannel } from "winui-svelte/state";
import { installAnimations } from "winui-svelte/web-apis/animations";
import { installPage } from "winui-svelte/web-apis/page";
import { exitWhenHostEnds, runWindow } from "winui-svelte/window";

import App from "@/App.svelte";
import type { PreviewSource } from "@/lib/capture/capture-schema.ts";
import { createWindowsPreviewSource } from "@/lib/capture/windows-preview-source.ts";
import { installPreviewSource } from "@/lib/display/display-previews.svelte.ts";
import { pillWindow } from "@/lib/pill-window.ts";
import { connectView } from "@/lib/view.svelte.ts";

// What the host gets once the pill is up: the typed link to answer its own messages on, and the
// pill's window
export interface MountedPill {
  readonly messaging: HostChannel<PillAction, WindowProtocol>["messaging"];
  readonly window: typeof pillWindow;
}

// Mounts the pill on the UI thread, over the port that carries the host's state protocol: the
// sidecar's window.ts and the app's UI worker both call it from inside `runOnUiThread`. `onStart`
// runs once the window thread's message pump has started.
//
// Nothing here is imported on demand. The bundler leaves out what a plain import does not use, but keeps
// all of a module imported on demand, and all of `winui-svelte` is every control there is: 40 MB of code,
// which takes 120 MB of memory.
export async function mountPill({
  port,
  previewSource,
  onStart
}: {
  port: MessagePort;
  previewSource?: PreviewSource;
  onStart?: (pill: MountedPill) => void;
}) {
  const channel = createHostChannel<PillAction, WindowProtocol>({ transport: createMessagePortTransport({ port }) });

  await connectView({ channel });
  await runWindow({
    webApis: [installAnimations, installPage],
    onStart() {
      installPreviewSource(previewSource ?? createWindowsPreviewSource());
      exitWhenHostEnds({ link: channel });
      mountControl({
        component: App,
        props: {}
      });
      onStart?.({
        messaging: channel.messaging,
        window: pillWindow
      });
    }
  });
}
