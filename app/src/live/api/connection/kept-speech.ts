import { BYTES_PER_PCM16_SAMPLE, MIC_RATE } from "@/live/api/constants.ts";

// What the person says while nobody listens, as the microphone's chunks, in the order it was said

const MS_PER_SECOND = 1000;
const MIC_BYTES_PER_MS = (MIC_RATE * BYTES_PER_PCM16_SAMPLE) / MS_PER_SECOND;
// Far longer than it takes to go on over another socket. What was said longer ago than this is no longer
// what the person waits for an answer to.
const MAX_KEPT_SPEECH_MS = 5000;
export const MAX_KEPT_SPEECH_BYTES = MAX_KEPT_SPEECH_MS * MIC_BYTES_PER_MS;

// A muted microphone goes on giving chunks, with nothing but zeros in them
function isSilent(pcm16: Uint8Array) {
  return pcm16.every(byte => byte === 0);
}

/** What is kept once this is said too. The oldest goes first when that is too much, and silence is never kept. */
export function keepSpeech({ kept, pcm16 }: { kept: readonly Uint8Array[]; pcm16: Uint8Array }) {
  if (isSilent(pcm16)) {
    return kept;
  }

  const chunks = [...kept, pcm16];
  let excess = chunks.reduce((sum, chunk) => sum + chunk.length, 0) - MAX_KEPT_SPEECH_BYTES;
  return chunks.filter(chunk => {
    const isRecent = excess <= 0;
    excess -= chunk.length;
    return isRecent;
  });
}
