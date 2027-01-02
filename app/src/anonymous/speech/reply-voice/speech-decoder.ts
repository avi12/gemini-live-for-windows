import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import type { Mp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import type { SpeechSource } from "@/anonymous/speech/speech-client.ts";
import { noop } from "@/lib/noop.ts";

export interface SpeechDecoderDeps {
  readonly speechKey: () => string | undefined;
  readonly speak: SpeechSource;
  readonly createDecoder: () => Promise<Mp3Decoder>;
}

interface Hearing {
  readonly signal: AbortSignal;
  readonly emit: (pcm16: Uint8Array) => void;
}

interface Words extends Hearing {
  readonly text: string;
  readonly voice: string;
}

/** What is said besides Live's own sound, as PCM16. One decoder serves it all, made when first needed. */
export function createSpeechDecoder({ speechKey, speak, createDecoder }: SpeechDecoderDeps) {
  // Kept for good, unlike what `createInFlight` shares, so that `free` also waits for one still being made
  let decoder: Promise<Mp3Decoder> | undefined;

  // One that could not be made is not kept: whoever needs it next tries again
  async function makeDecoder() {
    try {
      return await createDecoder();
    } catch (error) {
      decoder = undefined;
      throw error;
    }
  }

  async function freshDecoder() {
    decoder ??= makeDecoder();
    const mp3Decoder = await decoder;
    await mp3Decoder.reset();
    return mp3Decoder;
  }

  return {
    /** Has the speech service say a text. */
    async say({ text, voice, signal, emit }: Words) {
      const apiKey = speechKey();
      if (!apiKey) {
        throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, "Gemini's page has no speech key");
      }

      const mp3Decoder = await freshDecoder();
      for await (const mp3 of speak({
        text,
        voice,
        apiKey,
        signal
      })) {
        if (signal.aborted) {
          return;
        }

        emit(mp3Decoder.decode(mp3));
      }
    },
    /** Plays a recording. */
    async play({ mp3, signal, emit }: Hearing & { mp3: Uint8Array }) {
      const mp3Decoder = await freshDecoder();
      if (!signal.aborted) {
        emit(mp3Decoder.decode(mp3));
      }
    },
    async free() {
      const made = await decoder?.catch(noop);
      made?.free();
    }
  };
}
