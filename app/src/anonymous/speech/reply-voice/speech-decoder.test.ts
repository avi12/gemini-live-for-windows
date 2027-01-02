import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Mp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import { createSpeechDecoder } from "@/anonymous/speech/reply-voice/speech-decoder.ts";

const SOUND = new Uint8Array([1, 2]);

function build(makes: readonly (() => Promise<Mp3Decoder>)[]) {
  const waiting = [...makes];
  const heard: Uint8Array[] = [];
  const decoder = createSpeechDecoder({
    speechKey: () => undefined,
    async *speak() {},
    createDecoder: () => waiting.shift()?.() ?? Promise.reject(new Error("made once too often"))
  });
  return {
    decoder,
    heard,
    play: () =>
      decoder.play({
        mp3: SOUND,
        signal: new AbortController().signal,
        emit: pcm16 => heard.push(pcm16)
      })
  };
}

function createCountedDecoder() {
  const calls: string[] = [];
  const decoder: Mp3Decoder = {
    decode: mp3 => mp3,
    reset: () => Promise.resolve(),
    free: () => calls.push("free")
  };
  return {
    decoder,
    calls
  };
}

describe("the decoder of what is said besides Live's own sound", () => {
  it("is made once for all", async () => {
    const { play, heard } = build([() => Promise.resolve(createCountedDecoder().decoder)]);
    await Promise.all([play(), play()]);
    await play();
    assert.deepEqual(heard, [SOUND, SOUND, SOUND]);
  });

  it("is tried for again once it could not be made", async () => {
    const { decoder, play, heard } = build([
      () => Promise.reject(new Error("no memory")),
      () => Promise.resolve(createCountedDecoder().decoder)
    ]);
    await assert.rejects(play(), /no memory/);
    await play();
    assert.deepEqual(heard, [SOUND]);
    await decoder.free();
  });

  it("is freed though it was still being made when all ended", async () => {
    const { decoder: made, calls } = createCountedDecoder();
    const making = Promise.withResolvers<Mp3Decoder>();
    const { decoder, play } = build([() => making.promise]);
    const playing = play();
    const freeing = decoder.free();
    making.resolve(made);
    await Promise.all([playing, freeing]);
    assert.deepEqual(calls, ["free"]);
  });
});
