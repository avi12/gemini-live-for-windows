import {
  AnonymousError,
  AnonymousFailure,
  APP_ORIGIN,
  CHANNEL_VERSION,
  CLIENT_VERSION,
  DOWNLINK_REQUEST_ID,
  FIRST_REQUEST_ID,
  FORM_CONTENT_TYPE,
  HTTP_HEADERS_PARAM,
  MAX_EMPTY_DOWNLINKS,
  MIN_POLL_MS,
  POLL_RETRY_DELAY_MS,
  POLL_STALL_MS,
  REQUEST_TIMEOUT_MS,
  SESSION_ID_HEADER,
  SESSION_PATH,
  WEB_CHANNEL_CONTENT_TYPE
} from "@/anonymous/session/constants.ts";
import { createDownlinkParser, type DownlinkArray } from "@/anonymous/session/downlink-frames.ts";
import { type HttpFetch, requireUsable } from "@/anonymous/session/http.ts";
import type { PageTokens } from "@/anonymous/session/tokens.ts";
import type { UplinkMessage } from "@/anonymous/session/uplink-messages.ts";
import { toError } from "@/lib/error-message.ts";

interface WebChannelDeps {
  readonly fetch: HttpFetch;
  readonly tokens: PageTokens;
  // Says whose conversation it is; none for a visitor
  readonly accountHeaders?: (() => readonly string[]) | undefined;
  // Overridable for tests
  readonly stallMs?: number;
  readonly retryDelayMs?: number;
}

interface DownlinkHandlers {
  onArrays: (arrays: readonly DownlinkArray[]) => void;
  // Called once, when the downlink is over for good; undefined failure means it was stopped
  onEnd: (error: AnonymousError | undefined) => void;
}

const SESSION_ID_PATTERN = /"c","([^"]+)"/;

function httpHeaderLines({ tokens, accountHeaders }: { tokens: PageTokens; accountHeaders: readonly string[] }) {
  return [
    ...accountHeaders,
    `X-Goog-Api-Key:${tokens.apiKey}`,
    `X-Server-Token:${tokens.serverToken}`,
    `X-WebChannel-Content-Type:${WEB_CHANNEL_CONTENT_TYPE}`
  ]
    .map(line => `${line}\r\n`)
    .join("");
}

/**
 * Google's Closure WebChannel as the Gemini web page uses it: POSTs carry the uplink, a long-poll
 * GET carries the downlink. Knows the framing and the counters (request id, message offset, last
 * downlink array id) and nothing of what the messages mean.
 */
export function createWebChannel({
  fetch,
  tokens,
  accountHeaders = () => [],
  stallMs = POLL_STALL_MS,
  retryDelayMs = POLL_RETRY_DELAY_MS
}: WebChannelDeps) {
  const base = `${tokens.host}${SESSION_PATH}`;
  const stop = new AbortController();
  let requestId = FIRST_REQUEST_ID;
  let offset = 0;
  let lastArrayId = 0;
  let sessionId = "";
  let gsessionId = "";

  function form(messages: readonly UplinkMessage[]) {
    const body = new URLSearchParams();
    body.set("count", String(messages.length));
    body.set("ofs", String(offset));
    for (const [index, message] of messages.entries()) {
      body.set(`req${index}___data__`, JSON.stringify(message));
    }

    offset += messages.length;
    return body;
  }

  async function post({ query, messages }: { query: readonly [string, string][]; messages: readonly UplinkMessage[] }) {
    const params = new URLSearchParams([
      ...query,
      ["VER", CHANNEL_VERSION],
      ["RID", String(requestId)],
      ["CVER", CLIENT_VERSION],
      ["t", "1"]
    ]);
    requestId += 1;
    try {
      return await fetch(`${base}?${params}`, {
        method: "POST",
        redirect: "manual",
        headers: {
          origin: APP_ORIGIN,
          "content-type": FORM_CONTENT_TYPE
        },
        body: form(messages),
        signal: AbortSignal.any([stop.signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
      });
    } catch (error) {
      throw new AnonymousError(AnonymousFailure.UNREACHABLE, toError(error).message);
    }
  }

  async function open(first: UplinkMessage) {
    const response = requireUsable({
      response: await post({
        query: [
          ["X-HTTP-Session-Id", "gsessionid"],
          [
            HTTP_HEADERS_PARAM,
            httpHeaderLines({
              tokens,
              accountHeaders: accountHeaders()
            })
          ]
        ],
        messages: [first]
      }),
      genericFailure: AnonymousFailure.SETUP_REJECTED
    });
    sessionId = SESSION_ID_PATTERN.exec(await response.text())?.[1] ?? "";
    gsessionId = response.headers.get(SESSION_ID_HEADER) ?? "";

    if (!sessionId || !gsessionId) {
      throw new AnonymousError(AnonymousFailure.SETUP_REJECTED, "no session id");
    }
  }

  async function send(messages: readonly UplinkMessage[]) {
    const response = await post({
      query: [
        ["gsessionid", gsessionId],
        ["SID", sessionId],
        ["AID", String(lastArrayId)]
      ],
      messages
    });
    requireUsable({
      response,
      genericFailure: AnonymousFailure.SEND_REFUSED
    });
    // Read to its end, though nothing in it matters: a dropped body closes the connection, and about ten
    // of these go out every second, each of which would then pay for a new one
    await response.arrayBuffer();
  }

  // One long-poll; resolves with how many bytes it carried
  async function pollOnce(onArrays: DownlinkHandlers["onArrays"]) {
    const query = new URLSearchParams({
      gsessionid: gsessionId,
      VER: CHANNEL_VERSION,
      RID: DOWNLINK_REQUEST_ID,
      SID: sessionId,
      AID: String(lastArrayId),
      CI: "0",
      TYPE: "xmlhttp",
      t: "1"
    });
    // Aborts the poll when no byte arrives for `stallMs`; the server's keep-alives reset it
    const stall = new AbortController();
    let stallTimer: ReturnType<typeof setTimeout> | undefined;
    function armWatchdog() {
      clearTimeout(stallTimer);
      stallTimer = setTimeout(() => stall.abort(), stallMs);
      // A watchdog alone must not keep the process alive
      stallTimer.unref();
    }
    armWatchdog();
    let bytes = 0;
    try {
      const response = requireUsable({
        response: await fetch(`${base}?${query}`, {
          redirect: "manual",
          headers: {
            origin: APP_ORIGIN
          },
          signal: AbortSignal.any([stop.signal, stall.signal])
        })
      });
      const parser = createDownlinkParser();
      const decoder = new TextDecoder();
      for await (const chunk of response.body ?? []) {
        armWatchdog();
        bytes += chunk.byteLength;
        const arrays = parser.push(decoder.decode(chunk, { stream: true }));
        for (const array of arrays) {
          lastArrayId = array.id;
        }

        onArrays(arrays);
      }
    } catch (error) {
      // A stalled poll is just over; anything else is a real failure
      if (!stall.signal.aborted || stop.signal.aborted) {
        throw error;
      }
    } finally {
      clearTimeout(stallTimer);
    }

    return bytes;
  }

  // Resolves after `delayMs`, or at once when the channel stops
  function pause(delayMs: number) {
    return new Promise<void>(done => {
      const timer = setTimeout(done, delayMs);
      stop.signal.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          done();
        },
        { once: true }
      );
    });
  }

  async function listen({ onArrays, onEnd }: DownlinkHandlers) {
    let emptyInARow = 0;
    try {
      while (!stop.signal.aborted) {
        const startedAt = Date.now();
        const bytes = await pollOnce(onArrays);
        if (Date.now() - startedAt < MIN_POLL_MS) {
          await pause(retryDelayMs);
        }

        emptyInARow = bytes === 0 ? emptyInARow + 1 : 0;

        if (emptyInARow >= MAX_EMPTY_DOWNLINKS) {
          throw new AnonymousError(AnonymousFailure.SESSION_CLOSED, "downlink keeps ending empty");
        }
      }

      onEnd(undefined);
    } catch (error) {
      if (stop.signal.aborted) {
        onEnd(undefined);
        return;
      }

      onEnd(
        error instanceof AnonymousError
          ? error
          : new AnonymousError(AnonymousFailure.UNREACHABLE, toError(error).message)
      );
    }
  }

  return {
    open,
    send,
    // Runs in the background until stop(), a failure, or the server ending the session
    listen(handlers: DownlinkHandlers) {
      void listen(handlers);
    },
    stop: () => stop.abort()
  };
}

export type WebChannel = ReturnType<typeof createWebChannel>;
