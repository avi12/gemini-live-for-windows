import { get } from "node:https";

import { APP_URL, PAGE_MAX_HEADER_BYTES, REQUEST_TIMEOUT_MS } from "@/anonymous/session/constants.ts";

/** Reads the Gemini page once, without following redirects; the answer is a plain Response. */
export type PageReader = () => Promise<Response>;

const NULL_BODY_STATUSES = new Set([204, 205, 304]);

function toHeaders(raw: Record<string, string | string[] | undefined>) {
  const headers = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    for (const each of [value ?? []].flat()) {
      headers.append(name, each);
    }
  }

  return headers;
}

/**
 * node:https instead of fetch: the page's headers outgrow the 16 KB fetch allows in the Node the
 * app bundles (UND_ERR_HEADERS_OVERFLOW), and `maxHeaderSize` lifts it.
 */
export function readPageOverHttps(headers: Record<string, string> = {}) {
  return new Promise<Response>((resolve, reject) => {
    const request = get(
      APP_URL,
      {
        headers,
        maxHeaderSize: PAGE_MAX_HEADER_BYTES,
        timeout: REQUEST_TIMEOUT_MS
      },
      reply => {
        const parts: Buffer[] = [];
        reply.on("data", (part: Buffer) => parts.push(part));
        reply.on("error", reject);
        reply.on("end", () => {
          const status = reply.statusCode ?? 0;
          // These statuses forbid a body, and Response throws if given one
          const hasBody = !NULL_BODY_STATUSES.has(status);
          resolve(
            new Response(hasBody ? Buffer.concat(parts) : null, {
              status,
              headers: toHeaders(reply.headers)
            })
          );
        });
      }
    );
    request.on("timeout", () => request.destroy(new Error("page read timed out")));
    request.on("error", reject);
  });
}
