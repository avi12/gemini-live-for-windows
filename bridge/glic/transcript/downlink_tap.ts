// The Live downlink as Glic receives it: its WebChannel long-poll GETs, followed as they stream and
// cut into the server messages they carry. Frame layout: docs/live-transcript-wire.md.
import { z } from "@gemini-live/protocol/zod";

import type { Installation } from "@/shared/installation";

/** The Live channel; its long-poll GETs are the downlink (POSTs carry the mic up). */
const LIVE_CHANNEL_PATH = "/v1/processSession";
const XHR_DONE = 4;

/** A downlink being followed: the request, and how far into its text it has been read. */
interface Downlink {
  xhr: XMLHttpRequest;
  offset: number;
}

/** What the tap hands a newer bridge: the downlinks still streaming, so it reads on from there. */
export const downlinkHandoverSchema = z.array(
  z.object({
    xhr: z.custom<XMLHttpRequest>(value => typeof XMLHttpRequest !== "undefined" && value instanceof XMLHttpRequest),
    offset: z.number().int().nonnegative()
  })
);
type DownlinkHandover = z.infer<typeof downlinkHandoverSchema>;

/**
 * One WebChannel chunk: [[arrayId, payload], ...], where a content payload is [[null, MSG], ...]
 * and the rest are ["noop"], acks and status.
 */
function serverMessagesIn(chunk: string) {
  let frames: unknown;
  try {
    frames = JSON.parse(chunk);
  } catch {
    return [];
  }

  if (!Array.isArray(frames)) {
    return [];
  }

  const messages: unknown[] = [];
  for (const frame of frames) {
    const payload: unknown = Array.isArray(frame) ? frame[1] : null;
    if (!Array.isArray(payload)) {
      continue;
    }

    for (const entry of payload) {
      const isNullKeyedEntry = Array.isArray(entry) && entry[0] === null;
      if (isNullKeyedEntry) {
        messages.push(entry[1]);
      }
    }
  }
  return messages;
}

/**
 * Follows every Live downlink Glic opens, and those `handover` names, and hands `onServerMessage`
 * each server message, MSG, as its chunk completes.
 */
export function tapLiveDownlinks({
  installation,
  onServerMessage,
  handover
}: {
  installation: Installation;
  onServerMessage: (msg: unknown) => void;
  handover: DownlinkHandover | undefined;
}) {
  /** The downlinks still streaming. */
  const streaming = new Set<Downlink>();

  /** Parses one completed chunk; a frame we misread costs a caption, never Glic's own processing. */
  function readChunk(chunk: string) {
    try {
      for (const message of serverMessagesIn(chunk)) {
        onServerMessage(message);
      }
    } catch {
      // Dropped: see above.
    }
  }

  /**
   * Reads what a downlink has received since the last read. The body is "<length>\n<chunk>"
   * repeated, length in UTF-16 units, so each read parses only the chunks completed since. Reading
   * responseText takes nothing from Glic, whose own handler sees the same text.
   */
  function read(downlink: Downlink) {
    let text: string;
    try {
      text = downlink.xhr.responseText;
    } catch {
      streaming.delete(downlink);
      return; // a binary responseType: not a WebChannel downlink
    }

    if (downlink.xhr.readyState === XHR_DONE) {
      streaming.delete(downlink);
    }

    while (true) {
      const newline = text.indexOf("\n", downlink.offset);
      if (newline < 0) {
        return;
      }

      const length = Number(text.slice(downlink.offset, newline));
      const end = newline + 1 + length;
      const isTruncatedFrame = !Number.isInteger(length) || text.length < end;
      if (isTruncatedFrame) {
        return;
      }

      const chunk = text.slice(newline + 1, end);
      downlink.offset = end;
      readChunk(chunk);
    }
  }

  /** Follows a downlink XHR as it streams, from `offset` on (a handed-over one is read up to there). */
  function follow({ xhr, offset }: Downlink) {
    const downlink = {
      xhr,
      offset
    };
    streaming.add(downlink);
    for (const type of ["progress", "readystatechange"]) {
      installation.listen<Event>({
        target: xhr,
        type,
        listener: () => read(downlink)
      });
    }
  }

  for (const downlink of handover ?? []) {
    follow(downlink);
  }

  // Glic's WebChannel uses XMLHttpRequest (not fetch). Patch the prototype at document-start so
  // every channel XHR it creates is followed; only listeners are added, nothing is replaced.
  try {
    // Both of open's overloads in one signature, so the patch forwards exactly the arguments Glic
    // passed, whichever overload it called.
    type OpenRest = [async?: boolean, username?: string | null, password?: string | null];
    type SendArguments = [Document | XMLHttpRequestBodyInit | null | undefined];
    // The two methods as plain function properties, so they can be kept and called on each request.
    interface PatchablePrototype {
      open: (this: XMLHttpRequest, method: string, url: string | URL, ...rest: OpenRest) => void;
      send: (this: XMLHttpRequest, ...args: SendArguments) => void;
    }
    const xhrPrototype: PatchablePrototype = XMLHttpRequest.prototype;
    const xhrOpen = xhrPrototype.open;
    const xhrSend = xhrPrototype.send;
    const downlinks = new WeakSet<XMLHttpRequest>();
    installation.replace({
      target: xhrPrototype,
      key: "open",
      value(this: XMLHttpRequest, method: string, url: string | URL, ...rest: OpenRest) {
        const isLiveDownlink = String(method).toUpperCase() === "GET" && String(url).includes(LIVE_CHANNEL_PATH);
        if (isLiveDownlink) {
          downlinks.add(this);
        } else {
          downlinks.delete(this);
        }

        xhrOpen.call(this, method, url, ...rest);
      }
    });
    installation.replace({
      target: xhrPrototype,
      key: "send",
      value(this: XMLHttpRequest, ...args: SendArguments) {
        if (downlinks.has(this)) {
          follow({
            xhr: this,
            offset: 0
          });
        }

        xhrSend.apply(this, args);
      }
    });
  } catch {
    // Frozen XHR: the caption scrape still runs.
  }

  return {
    handOver: () =>
      [...streaming].map(({ xhr, offset }) => ({
        xhr,
        offset
      }))
  };
}
