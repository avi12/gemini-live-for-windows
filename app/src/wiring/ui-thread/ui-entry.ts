import type { MessagePort } from "node:worker_threads";

import { createMessagePortTransport } from "winui-svelte/state/host";

import { createKeyTriggerSender, KeySource } from "@/entry/activation/protocol.ts";
import { isFastPathSpikeRequested, startFastPathSpike } from "@/entry/fast-path/fast-path-spike.ts";
import { startFastPath } from "@/entry/fast-path/fast-path.ts";

// The Copilot key's fast path, heard on this thread because its hidden window needs this thread's
// message pump; each press goes to the main thread, which owns the conversation. The spike
// (scripts\Register-FastPathSpike.ps1) logs the messages instead of acting on them.
export function startKeyTriggers({ port }: { port: MessagePort }) {
  // Made first: it also tells the main thread that the pill is up, which the spike leaves true
  const send = createKeyTriggerSender({ transport: createMessagePortTransport({ port }) });
  if (isFastPathSpikeRequested()) {
    startFastPathSpike();
    return;
  }

  startFastPath({
    onTrigger: trigger =>
      send({
        trigger,
        source: KeySource.FAST_PATH
      })
  });
}
