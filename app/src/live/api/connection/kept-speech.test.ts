import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { keepSpeech, MAX_KEPT_SPEECH_BYTES } from "@/live/api/connection/kept-speech.ts";

const CHUNKS_AT_MOST = 4;
const CHUNK_BYTES = MAX_KEPT_SPEECH_BYTES / CHUNKS_AT_MOST;

function chunkOf(byte: number) {
  return new Uint8Array(CHUNK_BYTES).fill(byte);
}

const MUTED = chunkOf(0);

function keptOf(chunks: readonly Uint8Array[]) {
  let kept: readonly Uint8Array[] = [];
  for (const pcm16 of chunks) {
    kept = keepSpeech({
      kept,
      pcm16
    });
  }

  return kept;
}

describe("what is kept of what the person says", () => {
  it("is all of it, in the order it was said", () => {
    const said = [chunkOf(1), chunkOf(2), chunkOf(3), chunkOf(4)];
    assert.deepEqual(keptOf(said), said);
  });

  it("is the newest of it once there is more than the limit", () => {
    const said = [chunkOf(1), chunkOf(2), chunkOf(3), chunkOf(4), chunkOf(5), chunkOf(6)];
    assert.deepEqual(keptOf(said), said.slice(-CHUNKS_AT_MOST));
  });

  it("is nothing while the microphone is muted, however long that is", () => {
    const beforeMute = chunkOf(1);
    assert.deepEqual(keptOf([MUTED]), []);
    assert.deepEqual(keptOf([beforeMute, MUTED, MUTED, MUTED, MUTED, MUTED]), [beforeMute]);
  });
});
