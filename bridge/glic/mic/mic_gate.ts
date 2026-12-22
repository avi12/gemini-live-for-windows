// A mute that Live can't mistake for a broken mic. A disabled track sends pure digital silence,
// which Glic answers with "Your audio couldn't be heard"; this routes the microphone through a gain
// gate instead and mixes in a faint comfort noise, so a muted mic still sounds like a quiet room.
// Ported from interview-prep's mic mixer (apps/gemini-live/src/lib/mic-mixer.ts).
import { z } from "@gemini-live/protocol/zod";

import { tapLevel } from "@/glic/live/level_meter";

const COMFORT_NOISE_LEVEL = 0.001;
const GATE_RAMP_SECONDS = 0.01;
// A hidden page may not be allowed to run audio; past this, keep the raw microphone instead.
const RESUME_TIMEOUT_MS = 1000;

/**
 * A gate's shape, for checking one an earlier bridge made. Use it in a guard only: parsing wraps
 * `setOpen`, which would cut it off from the gain node it drives.
 */
export const micGateSchema = z.looseObject({
  stream: z.instanceof(MediaStream),
  setOpen: z.function({
    input: [z.boolean()],
    output: z.void()
  }),
  // The RMS of what the gate lets through; a gate made before it was added has none
  rms: z
    .function({
      input: [],
      output: z.number()
    })
    .optional()
});

export type MicGate = z.infer<typeof micGateSchema>;

/** One second of faint white noise, looped. */
function comfortNoise(context: AudioContext) {
  const buffer = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = (Math.random() * 2 - 1) * COMFORT_NOISE_LEVEL;
  }
  const noise = context.createBufferSource();
  noise.buffer = buffer;
  noise.loop = true;
  noise.start();
  return noise;
}

/** Without audio to run a gate on, muting falls back to disabling the tracks. */
function trackGate(microphone: MediaStream) {
  return {
    stream: microphone,
    setOpen(open) {
      for (const track of microphone.getAudioTracks()) {
        track.enabled = open;
      }
    },
    rms: () => 0
  } satisfies MicGate;
}

/**
 * Routes the microphone through a gate, or falls back to {@link trackGate} when audio can't run
 * here. Never throws: a mute that can't be built must not cost Live its microphone.
 */
export async function gateMicrophone(microphone: MediaStream) {
  return (await audioGate(microphone).catch(() => null)) ?? trackGate(microphone);
}

/** The gain gate with comfort noise; null when this page can't run audio. */
async function audioGate(microphone: MediaStream) {
  const context = new AudioContext();
  const running = await Promise.race([
    context.resume().then(() => context.state === "running"),
    new Promise<boolean>(resolve => setTimeout(() => resolve(false), RESUME_TIMEOUT_MS))
  ]).catch(() => false);
  if (!running) {
    void context.close();
    return null;
  }

  const destination = context.createMediaStreamDestination();
  const gate = context.createGain();
  context.createMediaStreamSource(microphone).connect(gate).connect(destination);
  const rms = tapLevel({
    context,
    source: gate,
    connect: (from, to) => from.connect(to)
  });
  comfortNoise(context).connect(destination);

  // Stopping the gated track stops the microphone too.
  const [gated] = destination.stream.getAudioTracks();
  if (gated) {
    const stopGated = gated.stop.bind(gated);
    gated.stop = () => {
      stopGated();
      for (const track of microphone.getTracks()) {
        track.stop();
      }
      void context.close();
    };
  }

  return {
    stream: destination.stream,
    setOpen(open) {
      gate.gain.setTargetAtTime(open ? 1 : 0, context.currentTime, GATE_RAMP_SECONDS);
    },
    rms
  } satisfies MicGate;
}
