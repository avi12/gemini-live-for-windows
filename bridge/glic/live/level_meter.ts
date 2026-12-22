// What the glow follows: the loudness of the sound the page plays (Gemini's voice) and of the
// microphone it listens to, read off an analyser tapped beside each, and reported to the app a few
// times a second, as the Google app for Android moves its glow with the voice.
import type { Installation } from "@/shared/installation";

/** How often the levels are read and sent. */
const REPORT_INTERVAL_MS = 33;

/** Decibels per tenfold amplitude. */
const AMPLITUDE_DECIBELS = 20;

/** The glow's floor: the Google app reads anything quieter than this as no voice at all. */
const SILENCE_DECIBELS = -50;

/** The RMS of {@link SILENCE_DECIBELS}: below it a source counts as silent, and nothing is sent. */
const SILENCE = 10 ** (SILENCE_DECIBELS / AMPLITUDE_DECIBELS);

/** A window of samples long enough to hold a few milliseconds of speech. */
const FFT_SIZE = 1024;

/** An analyser that reads the RMS of the sound at `source`, without changing what plays. */
export function tapLevel({
  context,
  source,
  connect
}: {
  context: BaseAudioContext;
  source: AudioNode;
  connect: (from: AudioNode, to: AudioNode) => void;
}) {
  const analyser = context.createAnalyser();
  analyser.fftSize = FFT_SIZE;
  connect(source, analyser);
  const samples = new Float32Array(analyser.fftSize);
  return () => {
    analyser.getFloatTimeDomainData(samples);
    let sumOfSquares = 0;
    for (const sample of samples) {
      sumOfSquares += sample * sample;
    }

    return Math.sqrt(sumOfSquares / samples.length);
  };
}

/** Reports each source's RMS while it is above silence, and a last zero when it falls below. */
export function reportLevels({
  installation,
  readers,
  report
}: {
  installation: Installation;
  readers: {
    speaker: () => number;
    microphone: () => number;
  };
  report: (level: { rms: number; isUser: boolean }) => void;
}) {
  const last = {
    speaker: 0,
    microphone: 0
  };

  function send({ source, isUser }: { source: keyof typeof last; isUser: boolean }) {
    const rms = readers[source]();
    const isAudible = rms > SILENCE;
    const hasBeenAudible = last[source] > SILENCE;
    last[source] = rms;

    const isSilentThroughout = !isAudible && !hasBeenAudible;
    if (isSilentThroughout) {
      return;
    }

    report({
      rms: isAudible ? rms : 0,
      isUser
    });
  }

  const timer = setInterval(() => {
    send({
      source: "speaker",
      isUser: false
    });
    send({
      source: "microphone",
      isUser: true
    });
  }, REPORT_INTERVAL_MS);
  installation.onDispose(() => clearInterval(timer));
}
