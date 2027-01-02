import { errorMessage } from "@/lib/error-message.ts";
import { createLevelThrottle } from "@/media/audio/signal/pacing/level-throttle.ts";
import type { Clock } from "@/media/clock.ts";

import { createMicPump } from "./mic-pump.ts";
import type { MicFrameSource } from "./mic-pump.ts";
import { createSpeakerPump } from "./speaker-pump.ts";
import type { SpeakerSink } from "./speaker-pump.ts";

// 20 ms: half the wakeups of the old 10 ms, still a quarter of the speaker's 80 ms lead and half of a
// 40 ms mic chunk
export const POLL_MILLISECONDS = 20;
const LEVEL_MILLISECONDS = 33;
const SPEAKER_LEAD_MILLISECONDS = 80;
const MAX_SPEAKER_QUEUE_SECONDS = 30;

// The graph as the session sees it: the real one and the loopback fixture (audio-graph.ts) both are this
export interface SessionGraph {
  readonly sampleRate: number;
  readonly channels: number;
  readonly quantumSamples: number;
  readonly micSource: MicFrameSource;
  readonly speakerSink: SpeakerSink;
  start(): void;
  close(): void;
}

function createLevelReport({ clock, emit }: { clock: Clock; emit: (rms: number) => void }) {
  const throttle = createLevelThrottle({
    intervalMilliseconds: LEVEL_MILLISECONDS,
    now: () => clock.now()
  });
  // Silence is reported once, when it begins: repeated zeros would wake the glow 30 times a second for nothing
  let lastEmitted = 0;

  function report(rms: number) {
    const isRepeatedSilence = rms === 0 && lastEmitted === 0;
    if (isRepeatedSilence) {
      return;
    }

    lastEmitted = rms;
    emit(rms);
  }

  function offer(rms: number) {
    const loudest = throttle.offer(rms);
    if (loudest !== undefined) {
      report(loudest);
    }
  }

  return {
    offer,
    // Nothing is heard here any more, and nobody else says so: the session that takes over starts out silent
    end: () => report(0)
  };
}

// Everything between the graph and the callbacks: one timer polls the mic tap and tops up the speaker
// feed (dynwinrt delivers no native-thread callbacks, so nothing here is event driven), levels are
// throttled to about 30 a second, and disposal stops the timer before the graph closes.
function createPumps({
  graph,
  clock,
  isMuted,
  onMicChunk,
  onMicLevel,
  onSpeakerLevel
}: {
  graph: SessionGraph;
  clock: Clock;
  isMuted: () => boolean;
  onMicChunk: (pcm16: Uint8Array<ArrayBuffer>) => void;
  onMicLevel: (rms: number) => void;
  onSpeakerLevel: (rms: number) => void;
}) {
  const micLevels = createLevelReport({
    clock,
    emit: onMicLevel
  });
  const speakerLevels = createLevelReport({
    clock,
    emit: onSpeakerLevel
  });
  const mic = createMicPump({
    source: graph.micSource,
    graphRate: graph.sampleRate,
    channels: graph.channels,
    isMuted,
    onChunk: onMicChunk,
    onLevel: micLevels.offer
  });
  const speaker = createSpeakerPump({
    sink: graph.speakerSink,
    graphRate: graph.sampleRate,
    channels: graph.channels,
    quantumSamples: graph.quantumSamples,
    leadMilliseconds: SPEAKER_LEAD_MILLISECONDS,
    maxQueuedSeconds: MAX_SPEAKER_QUEUE_SECONDS,
    onLevel: speakerLevels.offer
  });
  function endLevels() {
    micLevels.end();
    speakerLevels.end();
  }

  return {
    mic,
    speaker,
    endLevels
  };
}

export function createAudioSession({
  graph,
  clock,
  onMicChunk,
  onMicLevel,
  onSpeakerLevel,
  onFailure
}: {
  graph: SessionGraph;
  clock: Clock;
  onMicChunk: (pcm16: Uint8Array<ArrayBuffer>) => void;
  onMicLevel: (rms: number) => void;
  onSpeakerLevel: (rms: number) => void;
  onFailure: (message: string) => void;
}) {
  let isMuted = false;
  let isClosed = false;
  let stopTimer: (() => void) | undefined;

  const { mic, speaker, endLevels } = createPumps({
    graph,
    clock,
    isMuted: () => isMuted,
    onMicChunk,
    onMicLevel,
    onSpeakerLevel
  });

  function start() {
    graph.start();
    speaker.tick();
    stopTimer = clock.setInterval(
      () =>
        guarded(() => {
          speaker.tick();
          mic.poll();
        }),
      POLL_MILLISECONDS
    );
  }

  // Lets the microphone and the speaker go. What is left to say stays, for the session that takes over.
  function dispose() {
    if (isClosed) {
      return;
    }

    isClosed = true;
    stopTimer?.();
    endLevels();
    graph.close();
  }

  // A graph that breaks off is closed before anyone hears of it: it keeps the microphone in use for as long
  // as it is open
  function guarded(work: () => void) {
    try {
      work();
    } catch (error) {
      dispose();
      onFailure(errorMessage(error));
    }
  }

  // Also once the graph is gone: what was interrupted is not said on the next one either
  function flush() {
    if (isClosed) {
      speaker.clear();
      return;
    }

    guarded(speaker.flush);
  }

  return {
    start,
    dispose,
    play: speaker.write,
    flush,
    takeRest: speaker.takeRest,
    goOnWith: speaker.goOnWith,
    setMuted(isNowMuted: boolean) {
      isMuted = isNowMuted;
    },
    mic,
    speaker
  };
}

export type AudioSession = ReturnType<typeof createAudioSession>;
