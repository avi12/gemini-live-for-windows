import { MPEGDecoder, MPEGDecoderWebWorker } from "mpg123-decoder";

import type { LogSink } from "@/live/ports.ts";

// The package says it has no side effects yet names its worker class beside the decoder, and the
// bundler drops that class and breaks at start: reading both keeps it
const DECODERS = [MPEGDecoder, MPEGDecoderWebWorker] as const;

const PCM16_PEAK = 32_767;
const PCM16_FLOOR = -32_768;
const BYTES_PER_SAMPLE = 2;
const EXPECTED_SAMPLE_RATE = 24_000;

/**
 * Turns the reply's MP3 chunks into PCM16 at the rate the stream sets (24 kHz mono). It is
 * stateful: a frame may straddle two chunks, so chunks must be decoded in order, and `reset`
 * drops the half-heard rest when the reply is cut off or a new one starts.
 */
export interface Mp3Decoder {
  decode(mp3: Uint8Array): Uint8Array;
  reset(): Promise<void>;
  free(): void;
}

function toPcm16(samples: Float32Array) {
  const pcm = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const value = Math.round((samples[i] ?? 0) * PCM16_PEAK);
    pcm[i] = Math.min(PCM16_PEAK, Math.max(PCM16_FLOOR, value));
  }

  return new Uint8Array(pcm.buffer, 0, pcm.length * BYTES_PER_SAMPLE);
}

export async function createMp3Decoder(log: LogSink = console.warn) {
  const decoder = new DECODERS[0]();
  await decoder.ready;
  let hasWarnedRate = false;
  let hasWarnedError = false;
  return {
    decode(mp3: Uint8Array) {
      const decoded = decoder.decode(mp3);
      const isOddRate = decoded.sampleRate > 0 && decoded.sampleRate !== EXPECTED_SAMPLE_RATE;
      const shouldWarnRate = isOddRate && !hasWarnedRate;
      const hasErrors = decoded.errors.length > 0;
      const shouldWarnErrors = hasErrors && !hasWarnedError;
      if (shouldWarnRate) {
        hasWarnedRate = true;
        log(`anonymous mp3 sample rate ${decoded.sampleRate}, expected ${EXPECTED_SAMPLE_RATE}`);
      }

      if (shouldWarnErrors) {
        hasWarnedError = true;
        log(`anonymous mp3 decode errors: ${JSON.stringify(decoded.errors)}`);
      }

      const [left] = decoded.channelData;
      return left ? toPcm16(left) : new Uint8Array(0);
    },
    reset: () => decoder.reset(),
    free: () => decoder.free()
  } satisfies Mp3Decoder;
}

export type Mp3DecoderFactory = (log: LogSink) => Promise<Mp3Decoder>;
