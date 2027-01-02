import type net from "node:net";
import { createInterface } from "node:readline";

import type { Transport } from "@gemini-live/messaging";

import { parseJson } from "@/lib/json.ts";
import { noop } from "@/lib/noop.ts";

/**
 * One JSON envelope per line over a socket (a named pipe or TCP). When the other end is gone, a write
 * breaks the socket, which also closes it: whoever waits for an answer listens for that, so the error
 * itself is passed over here.
 */
export function socketTransport(socket: net.Socket) {
  socket.on("error", noop);
  const transport = {
    post(envelope) {
      socket.write(`${JSON.stringify(envelope)}\n`);
    },
    listen(receive) {
      const lines = createInterface({ input: socket });
      // readline emits its input's errors again as its own (Node 26, lib/internal/readline/interface.js)
      lines.on("error", noop);
      lines.on("line", line => receive(parseJson(line)));
    }
  } satisfies Transport;
  return transport;
}
