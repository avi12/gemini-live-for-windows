import { get } from "node:https";

import { PAGE_MAX_HEADER_BYTES, REQUEST_TIMEOUT_MS } from "@/anonymous/session/constants.ts";

/** Reads a public script once, without following redirects; the answer is a plain Response. */
export type ModuleReader = (url: string) => Promise<Response>;

// A voice module is about 470 KB; anything far past that is not the module
const MAX_MODULE_BYTES = 8_000_000;

/** node:https for the same reason as the page read: the bundled Node caps headers at 16 KB. */
export function readModuleOverHttps(url: string) {
  return new Promise<Response>((resolve, reject) => {
    const request = get(
      url,
      {
        maxHeaderSize: PAGE_MAX_HEADER_BYTES,
        timeout: REQUEST_TIMEOUT_MS
      },
      reply => {
        const parts: Buffer[] = [];
        let size = 0;
        reply.on("data", (part: Buffer) => {
          size += part.length;

          if (size > MAX_MODULE_BYTES) {
            reply.destroy(new Error("module too large"));
            return;
          }

          parts.push(part);
        });
        reply.on("error", reject);
        reply.on("end", () => {
          const headers = new Headers();
          const location = reply.headers.location;
          if (location) {
            headers.set("location", location);
          }

          resolve(
            new Response(Buffer.concat(parts), {
              status: reply.statusCode ?? 0,
              headers
            })
          );
        });
      }
    );
    request.on("timeout", () => request.destroy(new Error("module read timed out")));
    request.on("error", reject);
  });
}
