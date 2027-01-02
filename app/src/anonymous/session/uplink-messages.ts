import {
  FRAME_ENCODING_JPEG,
  FRAME_JPEG_QUALITY,
  MIC_RATE,
  MICROS_PER_MS,
  MS_PER_SECOND,
  NANOS_PER_MS,
  SETUP_LOCALE
} from "@/anonymous/session/constants.ts";

// One request message of the uplink; the server's `input` sits inside it (see docs/live-transcript-wire.md)
export type UplinkMessage = readonly unknown[];

const LANGUAGE_FLAG = 1;
const NO_TURN_DETECTION_OPTION = 2;

function encodeBase64(bytes: Uint8Array) {
  // A view, not a copy: this runs for every mic chunk and screen frame
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

/**
 * Numbers the inputs 1, 2, 3 and so on, across every kind, as Google's page does; the server
 * acknowledges them by number. Strings, because the field is a 64-bit integer.
 */
export function createInputCounter() {
  let latest = 0;
  return function nextId() {
    latest += 1;
    return String(latest);
  };
}

/**
 * The first message: the raw `initial_request` envelope. Only an account's conversations can be gone on
 * with; a visitor's are not kept.
 */
export function buildSetup({
  atMs,
  timeZone,
  conversationId
}: {
  atMs: number;
  timeZone: string;
  conversationId?: string | undefined;
}) {
  const conversation = conversationId === undefined ? null : [conversationId];
  return [
    [
      [LANGUAGE_FLAG, null, SETUP_LOCALE],
      String(Math.floor(atMs * MICROS_PER_MS)),
      null,
      null,
      null,
      null,
      null,
      [conversation, null, null, null, [null, null, null, NO_TURN_DETECTION_OPTION]],
      null,
      [[]],
      [timeZone]
    ]
  ];
}

function withInput(input: readonly unknown[]) {
  return [null, input];
}

/** Audio goes in the `mic_audio` slot: field 3 of the input. */
function micPart({ inputId, part }: { inputId: string; part: unknown }) {
  return withInput([inputId, null, part]);
}

/** Frames go in the `video_input` slot: field 7 of the input, not the audio slot. */
function videoPart({ inputId, video }: { inputId: string; video: unknown }) {
  return withInput([inputId, null, null, null, null, null, video]);
}

export function buildMicConfig(inputId: string) {
  return micPart({
    inputId,
    part: [[1, MIC_RATE, null, null, [[[]]]]]
  });
}

export function buildMicChunk({ inputId, pcm16 }: { inputId: string; pcm16: Uint8Array }) {
  return micPart({
    inputId,
    part: [null, [encodeBase64(pcm16)]]
  });
}

/** Playback reports go in field 4 of the input. */
export function buildPlaybackReport({ inputId, report }: { inputId: string; report: readonly unknown[] }) {
  return withInput([inputId, null, null, report]);
}

export function buildVideoConfig(inputId: string) {
  return videoPart({
    inputId,
    video: [null, [FRAME_ENCODING_JPEG, null, FRAME_JPEG_QUALITY]]
  });
}

export function buildVideoFrame({ inputId, jpeg, atMs }: { inputId: string; jpeg: Uint8Array; atMs: number }) {
  const seconds = Math.floor(atMs / MS_PER_SECOND);
  const nanos = (atMs % MS_PER_SECOND) * NANOS_PER_MS;
  return videoPart({
    inputId,
    video: [null, null, [encodeBase64(jpeg), null, [seconds, nanos]]]
  });
}
