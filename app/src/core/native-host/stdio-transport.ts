import type { Readable, Writable } from "node:stream";

import type { Transport } from "@gemini-live/messaging";

import { noop } from "@/lib/noop.ts";
import { parseJson } from "@/lib/parse-json.ts";

import { encodeFrame, readFrames } from "./frame.ts";

// Envelopes as a browser's native messaging frames; `closed` settles once the browser lets go of
// our input, with the reason when the input was not a valid stream of frames
export function stdioTransport({ input, output }: { input: Readable; output: Writable }) {
  let finish: (reason: unknown) => void = noop;
  const closed = new Promise<unknown>(resolve => {
    finish = resolve;
  });
  const transport: Transport = {
    post(envelope) {
      output.write(encodeFrame(JSON.stringify(envelope)));
    },
    listen(receive) {
      void (async () => {
        for await (const json of readFrames(input)) {
          receive(parseJson(json));
        }
      })().then(() => finish(undefined), finish);
    }
  };
  return {
    transport,
    closed
  };
}
