import { GlowMode } from "@gemini-live/protocol/view";
import type { PillGlow } from "@gemini-live/protocol/view";

// The Google app for Android maps a voice's RMS to its glow by decibels: -50 dBFS reads 0, -28 reads 1
const AMPLITUDE_DECIBELS = 20;
const FLOOR_DECIBELS_OFFSET = 50;
const RANGE_DECIBELS = 22;
// Levels go to the hundredth, so a burst of them coalesces
const LEVEL_STEPS = 100;

function clamp01(value: number) {
  return Math.min(Math.max(value, 0), 1);
}

// RMS (0..1 of full scale) -> the glow's 0..1, as the Google app computes it; silence reads 0
function levelOfRms(rms: number) {
  if (rms <= 0) {
    return 0;
  }

  const decibels = AMPLITUDE_DECIBELS * Math.log10(Math.min(rms, 1));
  return clamp01((decibels + FLOOR_DECIBELS_OFFSET) / RANGE_DECIBELS);
}

// Follows a voice's RMS from either side; a user below -50 dBFS (level 0) leaves Gemini's voice the
// glow. The RMS is mapped before rounding, since rounding the raw RMS would flatten quiet speech
export function followGlow({ glow, rms, isUser }: { glow: PillGlow; rms: number; isUser: boolean }) {
  const level = Math.round(levelOfRms(rms) * LEVEL_STEPS) / LEVEL_STEPS;
  const isUserQuiet = isUser && level === 0;
  if (isUserQuiet) {
    return glow;
  }

  return {
    mode: GlowMode.LEVEL,
    level,
    isUser
  };
}
