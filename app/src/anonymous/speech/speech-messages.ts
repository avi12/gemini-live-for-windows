import { decodeMessage, encodeMessage } from "@/anonymous/speech/protobuf.ts";

// The messages of the speech service behind the Listen button of Gemini's page. The field numbers are
// read from that page's code; the names are ours

const SERVICE = "synthesizer";
const AUDIO_ENCODING_MP3 = 8;

const Extension = {
  CLIENT_INFO: 294_000,
  TTS_REQUEST: 27_801_516,
  TTS_RESPONSE: 28_599_812
} as const;
const RequestField = {
  SERVICE: 1,
  IS_END_OF_DATA: 3
} as const;
const ClientInfoField = {
  APP_ID: 2,
  CLIENT_NAME: 16
} as const;
const TtsRequestField = {
  TEXT: 1,
  VOICE: 4,
  AUDIO_ENCODING: 10
} as const;
const ResponseField = { STATUS: 1 } as const;
const TtsResponseField = {
  AUDIO: 1,
  IS_END_OF_DATA: 2
} as const;
const ResponseStatus = {
  DONE: 1,
  ERROR: 2
} as const;

/** One request: who speaks what, then that there is no more to come. */
export function buildSpeechRequest({ text, voice }: { text: string; voice: string }) {
  const ttsRequest = encodeMessage([
    [TtsRequestField.TEXT, text],
    [TtsRequestField.VOICE, voice],
    [TtsRequestField.AUDIO_ENCODING, AUDIO_ENCODING_MP3]
  ]);
  // The page's own name for itself: with it the server finds the language from the text
  const clientInfo = encodeMessage([
    [ClientInfoField.APP_ID, "bard"],
    [ClientInfoField.CLIENT_NAME, "bard-web"]
  ]);
  return [
    encodeMessage([
      [RequestField.SERVICE, SERVICE],
      [Extension.CLIENT_INFO, clientInfo]
    ]),
    encodeMessage([[Extension.TTS_REQUEST, ttsRequest]]),
    encodeMessage([[RequestField.IS_END_OF_DATA, true]])
  ];
}

export function parseSpeechResponse(bytes: Uint8Array) {
  const response = decodeMessage(bytes);
  const speech = decodeMessage(response.bytes(Extension.TTS_RESPONSE));
  const status = response.number(ResponseField.STATUS);
  const isEndOfData = Boolean(speech.number(TtsResponseField.IS_END_OF_DATA));
  return {
    mp3: speech.bytes(TtsResponseField.AUDIO),
    isDone: isEndOfData || status === ResponseStatus.DONE,
    isError: status === ResponseStatus.ERROR
  };
}
