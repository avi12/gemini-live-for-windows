import { MessagePort, parentPort, workerData } from "node:worker_threads";

import type * as MountModule from "@gemini-live/pill/mount";
import { z } from "@gemini-live/protocol/zod";
import { createWindowModuleRunner } from "winui-svelte/runner";
import { runOnUiThread } from "winui-svelte/thread";

import type * as AuditModule from "#dev/audit/audit-window.ts";
import type * as FakeCaptureModule from "#dev/mock/fake-capture-bridge.ts";

import { PILL_ENTRY } from "./module-server.ts";

// Told to whoever started the window, once it is on the screen
const WINDOW_IS_UP = "up";
const AUDIT_ENTRY = "/dev/audit/audit-window.ts";
const FAKE_CAPTURE_ENTRY = "/dev/mock/fake-capture-bridge.ts";

const workerDataSchema = z.object({
  modules: z.instanceof(MessagePort),
  port: z.instanceof(MessagePort),
  isFakeCapture: z.boolean(),
  isAudit: z.boolean()
});

await runOnUiThread(async () => {
  const parsedData = workerDataSchema.safeParse(workerData);
  if (!parsedData.success) {
    throw new Error("the dev host passed no ports");
  }

  const { runner } = createWindowModuleRunner(parsedData.data.modules);
  const { mountPill } = await runner.import<typeof MountModule>(PILL_ENTRY);
  const { createFakePreviewSource } = await runner.import<typeof FakeCaptureModule>(FAKE_CAPTURE_ENTRY);
  const { serveAudit } = await runner.import<typeof AuditModule>(AUDIT_ENTRY);
  await mountPill({
    onStart() {
      if (parsedData.data.isAudit && parentPort !== null) {
        serveAudit(parentPort);
        return;
      }

      parentPort?.postMessage(WINDOW_IS_UP);
    },
    port: parsedData.data.port,
    ...(parsedData.data.isFakeCapture && {
      previewSource: createFakePreviewSource()
    })
  });
});
