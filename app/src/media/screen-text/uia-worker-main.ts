import type { MessagePort } from "node:worker_threads";

import { z } from "@gemini-live/protocol/zod";
import { DynCom } from "@microsoft/dynwinrt/com/unsafe";
import { readWindowText, withUiaClient } from "winui-svelte/automation";
import type { WindowText } from "winui-svelte/automation";

import { errorMessage } from "@/lib/error-message.ts";

// The multithreaded apartment Microsoft advises for a UI Automation client
const MULTITHREADED_APARTMENT = 0;

// What winui-svelte's createUiaWorker posts for a read of one window
const readRequestSchema = z.object({
  id: z.number().int(),
  target: z.object({ hwnd: z.bigint() }),
  excludeProcessId: z.exactOptional(z.number().int()),
  maxElements: z.exactOptional(z.number()),
  maxMilliseconds: z.exactOptional(z.number()),
  maxCharacters: z.exactOptional(z.number())
});

type ReadRequest = z.infer<typeof readRequestSchema>;

function readWindow({ target, excludeProcessId, ...limits }: Omit<ReadRequest, "id">) {
  return withUiaClient<WindowText | null>(client => {
    const root = client.elementFromHandle(target.hwnd);
    const isRootMissing = root === null;
    if (isRootMissing) {
      return null;
    }

    const isOwnProcess = excludeProcessId !== undefined && root.properties().processId === excludeProcessId;
    if (isOwnProcess) {
      return null;
    }

    return readWindowText({
      client,
      root,
      ...limits
    });
  });
}

// winui-svelte runs this body from a file beside its own module, which a bundled app does not have, so
// the app ships it as an entry of its own (uia-worker.ts) and hands createUiaWorker a `spawn` for it
export function startUiaWorker({ port }: { port: MessagePort | null }) {
  const isPortMissing = port === null;
  if (isPortMissing) {
    throw new Error("The UI Automation worker runs in a worker thread");
  }

  DynCom.initialize(MULTITHREADED_APARTMENT);
  port.on("message", async (message: unknown) => {
    const { id, ...request } = readRequestSchema.parse(message);
    try {
      port.postMessage({
        id,
        text: await readWindow(request)
      });
    } catch (error) {
      port.postMessage({
        id,
        error: errorMessage(error)
      });
    }
  });
}
