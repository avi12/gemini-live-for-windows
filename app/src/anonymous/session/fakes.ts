import { HttpStatus } from "@/anonymous/session/constants.ts";
import type { HttpFetch } from "@/anonymous/session/http.ts";
import type { Mp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import { createTokenProvider } from "@/anonymous/session/tokens.ts";

export const TEST_HOST = "https://geminiweb-pa.clients6.google.com";
export const SESSION_ID = "SID1";
export const GSESSION_ID = "GS1";

const PAGE_HTML = `<html>..."GK6dn":"${TEST_HOST}","d2zJAe":"KEY","PI9WOb":"TOK","VVlN6d":"SPEECH"...</html>`;

export const STARTED_PAYLOAD = [[null, [2]]];

export function pageResponse(html = PAGE_HTML) {
  return new Response(html, { status: HttpStatus.OK });
}

export function redirectResponse(location: string) {
  return new Response(null, {
    status: HttpStatus.FOUND,
    headers: {
      location
    }
  });
}

export function createFakeTokens({
  now = () => 0,
  reply = () => pageResponse()
}: {
  now?: () => number;
  reply?: (() => Response) | undefined;
} = {}) {
  const state = { reads: 0 };
  const provider = createTokenProvider({
    readPage() {
      state.reads += 1;
      return Promise.resolve(reply());
    },
    now
  });
  return {
    provider,
    state
  };
}

/** Frames `[[arrayId, payload], ...]` chunks the way the downlink body does. */
export function frameDownlink(arrays: readonly [number, unknown][]) {
  const json = JSON.stringify(arrays);
  return `${json.length}\n${json}`;
}

export function messageBody(body: unknown) {
  return [[null, body]];
}

/** A fake network: records every POST and lets a test push downlink text. */
export function createFakeWire({ openStatus = HttpStatus.OK }: { openStatus?: number } = {}) {
  const posts: {
    query: URLSearchParams;
    form: URLSearchParams;
    headers: Headers;
  }[] = [];
  const gets: URLSearchParams[] = [];
  const encoder = new TextEncoder();
  let downlink: ReadableStreamDefaultController<Uint8Array> | undefined;
  let status = openStatus;
  let isHolding = false;

  function fetch(...args: Parameters<HttpFetch>) {
    const [url, init = {}] = args;
    const { searchParams } = new URL(url);
    if (init.method === "POST") {
      posts.push({
        query: searchParams,
        form: init.body instanceof URLSearchParams ? init.body : new URLSearchParams(),
        headers: new Headers(init.headers)
      });
      const isOpen = searchParams.has("$httpHeaders");
      if (isHolding && !isOpen) {
        return new Promise<Response>(() => undefined);
      }

      const body = isOpen ? `[[0,["c","${SESSION_ID}","",8,12,30000]]]` : "";
      return Promise.resolve(
        new Response(body, {
          status: isOpen ? status : HttpStatus.OK,
          headers: {
            "x-http-session-id": GSESSION_ID
          }
        })
      );
    }

    gets.push(searchParams);
    const stream = new ReadableStream<Uint8Array>({
      start(controller) {
        downlink = controller;
        init.signal?.addEventListener("abort", () => controller.error(new Error("aborted")));
      }
    });
    return Promise.resolve(new Response(stream, { status: HttpStatus.OK }));
  }

  return {
    fetch,
    posts,
    gets,
    // From now on, non-setup POSTs never answer
    hold() {
      isHolding = true;
    },
    setOpenStatus(next: number) {
      status = next;
    },
    serve(text: string) {
      downlink?.enqueue(encoder.encode(text));
    },
    endDownlink() {
      downlink?.close();
    }
  };
}

export function createFakeDecoder() {
  const calls: string[] = [];
  const decoder: Mp3Decoder = {
    // Stands in for decoding: the "PCM" is the bytes it was given
    decode: mp3 => mp3,
    reset() {
      calls.push("reset");
      return Promise.resolve();
    },
    free() {
      calls.push("free");
    }
  };
  return {
    decoder,
    factory: () => Promise.resolve(decoder),
    calls
  };
}
