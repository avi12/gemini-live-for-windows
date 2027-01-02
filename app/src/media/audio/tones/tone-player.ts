import type { Tone } from "@/contracts/tone.ts";
import { delay } from "@/lib/delay.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { createFileGraph } from "@/media/audio/session/audio-graph.ts";

import { toneFile } from "./tone-file.ts";

// What the device still holds once the file is over
const TAIL_MILLISECONDS = 200;

interface TonePlayerOptions {
  dataDir: string;
  // The chosen speaker; null is Windows' default
  speakerId: () => string | null;
  log: (message: string) => void;
}

/**
 * Plays the tones on the chosen speaker. Each has a graph of its own, without a microphone: the
 * conversation's is already gone when it ends. A tone cuts the one before it off, as in Google's client.
 */
export function createTonePlayer({ dataDir, speakerId, log }: TonePlayerOptions) {
  let cutOff = Promise.withResolvers<void>();

  async function play({ tone, cut }: { tone: Tone; cut: Promise<void> }) {
    const filePath = await toneFile({
      tone,
      dataDir
    });
    const graph = await createFileGraph({
      filePath,
      speakerId: speakerId()
    });
    try {
      graph.start();
      await Promise.race([cut, delay(graph.milliseconds + TAIL_MILLISECONDS)]);
    } finally {
      graph.close();
    }
  }

  async function playOrLog(options: Parameters<typeof play>[0]) {
    try {
      await play(options);
    } catch (error) {
      log(`tone ${options.tone} failed: ${errorMessage(error)}`);
    }
  }

  return (tone: Tone) => {
    cutOff.resolve();
    cutOff = Promise.withResolvers<void>();
    void playOrLog({
      tone,
      cut: cutOff.promise
    });
  };
}
