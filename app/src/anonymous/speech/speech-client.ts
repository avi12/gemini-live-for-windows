import {
  AnonymousError,
  AnonymousFailure,
  CHANNEL_VERSION,
  CLIENT_VERSION,
  FIRST_REQUEST_ID,
  HTTP_HEADERS_PARAM
} from "@/anonymous/session/constants.ts";
import { createDownlinkParser } from "@/anonymous/session/downlink-frames.ts";
import { type HttpFetch, requireUsable } from "@/anonymous/session/http.ts";
import { buildSpeechRequest, parseSpeechResponse } from "@/anonymous/speech/speech-messages.ts";

const SPEECH_URL = "https://speechs3proto2-pa.googleapis.com/s3web/prod/streaming/channel";
const SERVER_TIMEOUT_SECONDS = 600;
const SPEECH_CONTENT_TYPE = "application/x-protobuf";
// The query parameter that carries the whole request in the channel's first GET
const FIRST_REQUESTS_PARAM = "$req";
// With a key it does not take, the server keeps the channel open and says nothing
const SILENCE_TIMEOUT_MS = 4000;

export interface SpeechRequest {
  readonly text: string;
  // A voice's id on Gemini's own list
  readonly voice: string;
  readonly apiKey: string;
  readonly signal: AbortSignal;
}

/** Says one text in one of Gemini's voices: the MP3, in pieces as they come. */
export type SpeechSource = (request: SpeechRequest) => AsyncIterable<Uint8Array>;

function speechUrl({ text, voice, apiKey }: Omit<SpeechRequest, "signal">) {
  const headers = [
    `X-Goog-Api-Key:${apiKey}`,
    `X-Server-Timeout:${SERVER_TIMEOUT_SECONDS}`,
    `X-WebChannel-Content-Type:${SPEECH_CONTENT_TYPE}`
  ];
  const messages = buildSpeechRequest({
    text,
    voice
  });
  const requests = messages.map(
    (message, i) => `req${i}___data__=${encodeURIComponent(Buffer.from(message).toString("base64"))}`
  );
  const query = new URLSearchParams({
    VER: CHANNEL_VERSION,
    RID: String(FIRST_REQUEST_ID),
    CVER: CLIENT_VERSION,
    "X-HTTP-Session-Id": "gsessionid",
    [HTTP_HEADERS_PARAM]: headers.map(line => `${line}\r\n`).join(""),
    [FIRST_REQUESTS_PARAM]: [`count=${messages.length}`, "ofs=0", ...requests].join("&"),
    SID: "null",
    t: "1"
  });
  return `${SPEECH_URL}?${query}`;
}

// A response's payload is one base64 string; the channel's own messages carry more, or the word noop
function responseBytes(payload: unknown) {
  const isResponse = Array.isArray(payload) && payload.length === 1;
  const data: unknown = isResponse ? payload[0] : undefined;
  const isChannelWord = data === "noop" || data === "close";
  return typeof data === "string" && !isChannelWord ? new Uint8Array(Buffer.from(data, "base64")) : undefined;
}

// Aborts the request when nothing is heard for a while
function createSilenceWatch() {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    signal: controller.signal,
    heard() {
      clearTimeout(timer);
      timer = setTimeout(
        () => controller.abort(new AnonymousError(AnonymousFailure.UNREACHABLE, "speech fell silent")),
        SILENCE_TIMEOUT_MS
      );
    },
    end() {
      clearTimeout(timer);
      controller.abort();
    }
  };
}

/**
 * Reads the speech service's messages out of the channel's body.
 * @yields each message as it comes
 */
async function* readMessages(body: AsyncIterable<Uint8Array>) {
  const parser = createDownlinkParser();
  const decoder = new TextDecoder();
  for await (const bytes of body) {
    for (const { payload } of parser.push(decoder.decode(bytes, { stream: true }))) {
      const data = responseBytes(payload);
      if (data) {
        yield parseSpeechResponse(data);
      }
    }
  }
}

/**
 * Gemini's Listen button without the page: one GET carries the whole request and streams MP3 back.
 * It needs no account, only the key every copy of the public page holds. The server leaves the channel
 * open after its last response, so this closes it.
 */
export function createSpeechSource({
  fetch = globalThis.fetch
}: {
  fetch?: HttpFetch;
} = {}) {
  return async function* speak({ signal, ...request }: SpeechRequest) {
    const watch = createSilenceWatch();
    watch.heard();
    try {
      const { body } = requireUsable({
        response: await fetch(speechUrl(request), {
          redirect: "manual",
          signal: AbortSignal.any([signal, watch.signal])
        })
      });
      for await (const { mp3, isDone, isError } of readMessages(body ?? new ReadableStream())) {
        watch.heard();

        if (isError) {
          throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, "the speech service refused the text");
        }

        if (mp3) {
          yield mp3;
        }

        if (isDone) {
          return;
        }
      }

      throw new AnonymousError(AnonymousFailure.UNREACHABLE, "the speech ended early");
    } finally {
      watch.end();
    }
  };
}
