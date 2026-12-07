import { defineMessaging } from "winui-svelte/messaging";
import type { Transport } from "winui-svelte/state/host";

import { unwrapParsed } from "@/lib/unwrap-parsed.ts";
import type { OverlayLog } from "@/overlays/ports.ts";
import { coverBorderSchema, OverlayMessage } from "@/overlays/protocol.ts";
import type { CoverBorder, OverlayProtocol } from "@/overlays/protocol.ts";

// What the controller can ask of the windows (UI worker)
export interface OverlayWindowHost {
  coverBorder(options: CoverBorder): void;
  hideBorder(): void;
}

// The windows' end of the overlay link (UI worker): serves the controller's requests with `host`
export function serveOverlayWindows({
  transport,
  host,
  log
}: {
  transport: Transport;
  host: OverlayWindowHost;
  log: OverlayLog;
}) {
  const messaging = defineMessaging<OverlayProtocol>({
    transport,
    onError: error => log.write(`overlays: ${error.message}`)
  });

  messaging.onMessage(OverlayMessage.COVER_BORDER, message => {
    host.coverBorder(unwrapParsed(coverBorderSchema.safeParse(message.data)));
  });
  messaging.onMessage(OverlayMessage.HIDE_BORDER, () => {
    host.hideBorder();
  });

  return () => messaging.close();
}
