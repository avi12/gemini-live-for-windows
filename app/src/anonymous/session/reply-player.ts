import { createAudioPipeline } from "@/anonymous/session/audio-pipeline.ts";
import type { Mp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import type { createPlaybackReports } from "@/anonymous/session/playback-reports.ts";
import { createReplyVoice, type ReplyVoiceDeps, type VoiceSample } from "@/anonymous/speech/reply-voice.ts";
import type { TimedText } from "@/anonymous/speech/sentences.ts";

interface ReplyPlayerDeps extends Omit<ReplyVoiceDeps, "onReplyPcm16" | "onSamplePcm16" | "onFlush" | "onComplete"> {
  readonly decoder: Mp3Decoder;
  readonly playback: ReturnType<typeof createPlaybackReports>;
  readonly play: (pcm16: Uint8Array) => void;
  readonly flush: () => void;
}

/**
 * A reply on its way to the speaker: decoded in order, said in the chosen voice, and reported to the
 * server as it is heard. Text and the reply's end wait their turn behind the audio sent before them.
 */
export function createReplyPlayer({ decoder, playback, play, flush, ...deps }: ReplyPlayerDeps) {
  const voice = createReplyVoice({
    ...deps,
    onReplyPcm16(pcm16) {
      playback.onAudio(pcm16);
      play(pcm16);
    },
    onSamplePcm16: play,
    onFlush() {
      playback.onFlushed();
      flush();
    },
    onComplete: () => playback.onComplete()
  });
  const pipeline = createAudioPipeline({
    decoder,
    onPcm16: pcm16 => voice.onAudio(pcm16)
  });

  // What the server calls its replies, on the connection in use. Another one starts counting again, so it
  // gets a new object, and a name from the one before is told by the object it was noted in
  let naming: { latest?: string } = {};

  return {
    onAudio: (mp3: Uint8Array) => pipeline.push(mp3),
    onText: (fragment: TimedText) => pipeline.run(() => voice.onText(fragment)),
    onGeneration(id: string) {
      const mine = naming;
      // The server may name a reply more than once
      if (id === mine.latest) {
        return;
      }

      mine.latest = id;
      pipeline.restart();
      // Behind the end of the reply before, which would pass for the end of this one otherwise
      pipeline.run(() => {
        voice.onGeneration();

        if (mine === naming) {
          playback.onGeneration(id);
        }
      });
    },
    onComplete: () => pipeline.run(() => voice.onComplete()),
    /** The rest of it is not to be heard, as the same is answered anew. */
    onDropped() {
      pipeline.cut();
      voice.cut();
    },
    onInterrupted() {
      pipeline.cut();
      voice.cut();

      // Its name may have waited behind the sound that was just dropped
      if (naming.latest !== undefined) {
        playback.onGeneration(naming.latest);
      }

      playback.onInterrupted();
    },
    /** The connection is gone: its reply plays on, and nobody is told how much of it was heard. */
    onConnectionLeft() {
      naming = {};
      playback.stop();
    },
    playSample: (sample: VoiceSample) => voice.playSample(sample),
    stopSample: (sample: VoiceSample) => voice.stopSample(sample),
    async close() {
      voice.cut();
      await pipeline.close();
      await voice.close();
    }
  };
}

export type ReplyPlayer = ReturnType<typeof createReplyPlayer>;
