import { z } from "@gemini-live/protocol/zod";
import { WebSocket } from "ws";

const SEND_TIMEOUT_MS = 10_000;

const cdpFrameSchema = z.object({
  id: z.number(),
  result: z.unknown().optional(),
  error: z.object({ message: z.string() }).optional()
});

// A minimal Chrome DevTools Protocol client: one request at a time waits on its own id, matching
// whatever frame the browser answers with, then parses that frame's `result` against the caller's
// own schema rather than handing back `unknown` - every round trip is validated, not cast. Used
// only to ask the browser's own Storage domain for its decrypted cookies; nothing here drives a page.
export function connectCdp(webSocketUrl: string) {
  return new Promise<{
    send: <T>(method: string, resultSchema: z.ZodType<T>, params?: Record<string, unknown>) => Promise<T>;
    close: () => void;
  }>((resolve, reject) => {
    const socket = new WebSocket(webSocketUrl);
    const pending = new Map<
      number,
      {
        resolve: (value: unknown) => void;
        reject: (error: Error) => void;
      }
    >();
    let nextId = 1;

    socket.on("open", () => {
      resolve({
        send<T>(method: string, resultSchema: z.ZodType<T>, params?: Record<string, unknown>) {
          return new Promise<T>((sendResolve, sendReject) => {
            const id = nextId;
            nextId += 1;
            const timeout = setTimeout(() => {
              pending.delete(id);
              sendReject(new Error(`CDP ${method} timed out`));
            }, SEND_TIMEOUT_MS);
            pending.set(id, {
              resolve(value) {
                clearTimeout(timeout);
                const parsed = resultSchema.safeParse(value);
                if (parsed.success) {
                  sendResolve(parsed.data);
                } else {
                  sendReject(new Error(`CDP ${method} response: ${parsed.error.message}`));
                }
              },
              reject(error) {
                clearTimeout(timeout);
                sendReject(error);
              }
            });
            socket.send(
              JSON.stringify({
                id,
                method,
                params
              })
            );
          });
        },
        close() {
          socket.close();
        }
      });
    });
    socket.on("error", reject);
    socket.on("message", (data, isBinary) => {
      const isText = !isBinary && Buffer.isBuffer(data);
      if (!isText) {
        return;
      }

      let json: unknown;
      try {
        json = JSON.parse(data.toString("utf8"));
      } catch {
        return;
      }

      const frame = cdpFrameSchema.safeParse(json);
      if (!frame.success) {
        return;
      }

      const parsed = frame.data;

      const waiting = pending.get(parsed.id);
      if (!waiting) {
        return;
      }

      pending.delete(parsed.id);

      if (parsed.error) {
        waiting.reject(new Error(parsed.error.message));
      } else {
        waiting.resolve(parsed.result);
      }
    });
  });
}

export type CdpClient = Awaited<ReturnType<typeof connectCdp>>;
