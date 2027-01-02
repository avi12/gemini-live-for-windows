export const APP_URL = "https://gemini.google.com/app";
export const APP_ORIGIN = "https://gemini.google.com";
export const SESSION_PATH = "/v1/processSession";

// The page's own names for the three values the WebChannel needs, and the key of its speech service
export const PageValue = {
  HOST: "GK6dn",
  API_KEY: "d2zJAe",
  SERVER_TOKEN: "PI9WOb",
  SPEECH_KEY: "VVlN6d",
  REQUEST_TOKEN: "SNlM0e",
  BUILD_LABEL: "cfb2h",
  PAGE_SESSION: "FdrFJe"
} as const;

// The server token may be short-lived, so the page values are kept briefly
export const TOKEN_TTL_MS = 10 * 60 * 1000;
// The page answers with ~27 KB of headers; Node before 26 stops at 16 KB
export const PAGE_MAX_HEADER_BYTES = 64 * 1024;

export const CHANNEL_VERSION = "8";
export const CLIENT_VERSION = "22";
export const FIRST_REQUEST_ID = 51_000;
export const DOWNLINK_REQUEST_ID = "rpc";
export const WEB_CHANNEL_CONTENT_TYPE = "application/json+protobuf";
export const FORM_CONTENT_TYPE = "application/x-www-form-urlencoded";
// The query parameter that carries the headers a browser would have sent
export const HTTP_HEADERS_PARAM = "$httpHeaders";
export const SESSION_ID_HEADER = "x-http-session-id";

export const SETUP_LOCALE = "en-US";
export const MICROS_PER_MS = 1000;
export const NANOS_PER_MS = 1_000_000;
export const MS_PER_SECOND = 1000;

export const MIC_RATE = 16_000;
export const MIC_BYTES_PER_MS = (MIC_RATE * 2) / 1000;
// Gemini's voice once decoded: 24 kHz mono PCM16
const REPLY_RATE = 24_000;
export const REPLY_BYTES_PER_MS = (REPLY_RATE * 2) / MS_PER_SECOND;
// Uplink backlog limits: more mic audio than this waiting means the network cannot keep up
export const MAX_QUEUED_AUDIO_MS = 5000;
export const MAX_QUEUED_FRAMES = 2;
export const FRAME_ENCODING_JPEG = 1;
export const FRAME_JPEG_QUALITY = 0.7;
export const SETUP_ANSWER = 2;
export const SETUP_TIMEOUT_MS = 10_000;
export const REQUEST_TIMEOUT_MS = 15_000;
// A downlink that ends with nothing in it this many times in a row is a dead session, not a poll
export const MAX_EMPTY_DOWNLINKS = 3;
// The server's keep-alive ("noop") interval; a poll silent for three of them is stalled
const NOOP_INTERVAL_MS = 30_000;
const STALL_NOOP_INTERVALS = 3;
export const POLL_STALL_MS = NOOP_INTERVAL_MS * STALL_NOOP_INTERVALS;
// A poll that ends sooner than this is followed by a pause, so a fast failure cannot spin
export const MIN_POLL_MS = 1000;
export const POLL_RETRY_DELAY_MS = 1000;

// Status codes the server sends as {__sm__: {status: [[[code, text]]]}}
export const StatusCode = {
  INTERNAL_ERROR: 13
} as const;

export const HttpStatus = {
  OK: 200,
  FOUND: 302,
  REDIRECT_MIN: 300,
  REDIRECT_MAX: 399,
  TOO_MANY_REQUESTS: 429
} as const;

// Why an anonymous session could not start or had to end. The values are the `reason` the engine
// ends with, so the pill can tell them apart and show its own words.
export const AnonymousFailure = {
  ROBOT_CHECK: "robotCheck",
  SIGN_IN_REQUIRED: "signInRequired",
  UNREACHABLE: "unreachable",
  UNEXPECTED_RESPONSE: "unexpectedResponse",
  SETUP_REJECTED: "setupRejected",
  SEND_REFUSED: "sendRefused",
  SESSION_ERROR: "sessionError",
  SESSION_CLOSED: "sessionClosed"
} as const;

export type AnonymousFailure = (typeof AnonymousFailure)[keyof typeof AnonymousFailure];

export class AnonymousError extends Error {
  readonly failure: AnonymousFailure;

  constructor(failure: AnonymousFailure, detail = "") {
    super(detail.length > 0 ? `${failure}: ${detail}` : failure);
    this.name = "AnonymousError";
    this.failure = failure;
  }
}
