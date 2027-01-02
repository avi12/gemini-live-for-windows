import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { frameDownlink } from "@/anonymous/session/fakes.ts";
import { decodeMessage, encodeMessage } from "@/anonymous/speech/protobuf.ts";
import { createSpeechSource } from "@/anonymous/speech/speech-client.ts";

const TTS_REQUEST = 27_801_516;
const TTS_RESPONSE = 28_599_812;
const VOICE_FIELD = 4;
const DONE = 1;
const ERROR = 2;

function responseOf(...messages: readonly Uint8Array[]) {
  const arrays = messages.map(
    (message, i) => [i, [Buffer.from(message).toString("base64")]] satisfies [number, unknown]
  );
  return new Response(
    [...arrays, [messages.length, ["noop"]] satisfies [number, unknown]].map(each => frameDownlink([each])).join("")
  );
}

function audioMessage(bytes: readonly number[]) {
  return encodeMessage([[TTS_RESPONSE, encodeMessage([[1, Uint8Array.from(bytes)]])]]);
}

async function collect(response: Response) {
  const urls: URL[] = [];
  const speak = createSpeechSource({
    fetch(url) {
      urls.push(new URL(url));
      return Promise.resolve(response);
    }
  });
  const heard: number[] = [];
  for await (const mp3 of speak({
    text: "Hello",
    voice: "ursa",
    apiKey: "KEY",
    signal: new AbortController().signal
  })) {
    heard.push(...mp3);
  }

  return {
    heard,
    url: urls[0]
  };
}

describe("the speech client", () => {
  it("asks for the text in the voice, with the page's key and no account", async () => {
    const { heard, url } = await collect(
      responseOf(audioMessage([5, 6]), audioMessage([7]), encodeMessage([[1, DONE]]))
    );
    assert.deepEqual(heard, [5, 6, 7]);
    assert.match(url?.searchParams.get("$httpHeaders") ?? "", /X-Goog-Api-Key:KEY/);
    const request = new URLSearchParams(url?.searchParams.get("$req") ?? "").get("req1___data__") ?? "";
    const spoken = decodeMessage(decodeMessage(new Uint8Array(Buffer.from(request, "base64"))).bytes(TTS_REQUEST));
    assert.equal(Buffer.from(spoken.bytes(VOICE_FIELD) ?? []).toString(), "ursa");
  });

  it("fails on an error, a robot check and a stream that stops short", async () => {
    await assert.rejects(collect(responseOf(encodeMessage([[1, ERROR]]))), /unexpectedResponse/);
    await assert.rejects(collect(new Response(null, { status: 429 })), /robotCheck/);
    await assert.rejects(collect(responseOf(audioMessage([5]))), /unreachable/);
  });
});
