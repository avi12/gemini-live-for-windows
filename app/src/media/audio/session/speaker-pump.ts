import { SPEAKER_RATE } from "@/live/api/constants.ts";
import { MILLISECONDS_PER_SECOND } from "@/media/audio/audio-format.ts";
import { bytesToFloats, rmsOf, spreadToChannels } from "@/media/audio/signal/conversion/pcm.ts";
import { createResampler } from "@/media/audio/signal/conversion/resampler.ts";

import { createSpeakerQueue } from "./speaker-queue.ts";

const MAX_QUANTA_PER_TICK = 100;

// Where the pump feeds the graph's input node: samples are per channel, the frame is interleaved floats
export interface SpeakerSink {
  readonly queuedSamples: number;
  write(interleaved: Float32Array): void;
  discard(): void;
}

// Nothing to say: top the lead up with one reused zeroed quantum, no allocation, no level to report. The
// sink copies the bytes it is given, so the same frame serves every write.
function feedSilence({
  sink,
  queue,
  silence,
  leadSamples,
  onLevel
}: {
  sink: SpeakerSink;
  queue: ReturnType<typeof createSpeakerQueue>;
  silence: Float32Array;
  leadSamples: number;
  onLevel: (rms: number) => void;
}) {
  let isFed = false;
  for (let iQuantum = 0; iQuantum < MAX_QUANTA_PER_TICK && sink.queuedSamples < leadSamples; iQuantum++) {
    queue.markUnderrun();
    sink.write(silence);
    isFed = true;
  }

  if (isFed) {
    onLevel(0);
  }
}

function feedSink({
  sink,
  queue,
  silence,
  quantumSamples,
  channels,
  leadSamples,
  onLevel
}: {
  sink: SpeakerSink;
  queue: ReturnType<typeof createSpeakerQueue>;
  silence: Float32Array;
  quantumSamples: number;
  channels: number;
  leadSamples: number;
  onLevel: (rms: number) => void;
}) {
  const isIdle = queue.queuedSamples === 0;
  if (isIdle) {
    feedSilence({
      sink,
      queue,
      silence,
      leadSamples,
      onLevel
    });
    return;
  }

  let rms = 0;
  let isFed = false;
  for (let iQuantum = 0; iQuantum < MAX_QUANTA_PER_TICK && sink.queuedSamples < leadSamples; iQuantum++) {
    const mono = queue.take(quantumSamples);
    rms = Math.max(rms, rmsOf(mono));
    sink.write(
      spreadToChannels({
        mono,
        channels
      })
    );
    isFed = true;
  }

  if (isFed) {
    onLevel(rms);
  }
}

// Model speech (24 kHz PCM16) -> graph rate -> a bounded queue -> the graph, kept `leadMilliseconds`
// ahead of the speakers. Idle, it feeds silence, so the graph never starves.
export function createSpeakerPump({
  sink,
  graphRate,
  channels,
  quantumSamples,
  leadMilliseconds,
  maxQueuedSeconds,
  onLevel
}: {
  sink: SpeakerSink;
  graphRate: number;
  channels: number;
  quantumSamples: number;
  leadMilliseconds: number;
  maxQueuedSeconds: number;
  onLevel: (rms: number) => void;
}) {
  const resampler = createResampler({
    from: SPEAKER_RATE,
    to: graphRate
  });
  const queue = createSpeakerQueue({ maxSamples: graphRate * maxQueuedSeconds });
  const leadSamples = Math.round((graphRate * leadMilliseconds) / MILLISECONDS_PER_SECOND);
  // Zeroed once: one interleaved quantum of silence, reused by every idle feed
  const silence = new Float32Array(quantumSamples * channels);

  function write(pcm16: Uint8Array) {
    return queue.enqueue(resampler.process(bytesToFloats(pcm16)));
  }

  function flush() {
    queue.clear();
    sink.discard();
  }

  // What is still to be said, for the graph that takes over; nothing of it stays here
  function takeRest() {
    return {
      samples: queue.take(queue.queuedSamples),
      sampleRate: graphRate
    };
  }

  function goOnWith({ samples, sampleRate }: ReturnType<typeof takeRest>) {
    const takenOver = createResampler({
      from: sampleRate,
      to: graphRate
    });
    return queue.enqueue(takenOver.process(samples));
  }

  return {
    write,
    flush,
    takeRest,
    goOnWith,
    // What is queued, and nothing of what the graph holds
    clear: queue.clear,
    tick: () =>
      feedSink({
        sink,
        queue,
        silence,
        quantumSamples,
        channels,
        leadSamples,
        onLevel
      }),
    get queuedMilliseconds() {
      return (queue.queuedSamples * MILLISECONDS_PER_SECOND) / graphRate;
    },
    get underruns() {
      return queue.underruns;
    },
    get droppedSamples() {
      return queue.droppedSamples;
    }
  };
}
