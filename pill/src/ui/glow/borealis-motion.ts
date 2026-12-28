// What moves the glow from frame to frame, as the Google app for Android drives it: a clock running at
// the look's speed, the voice level and the gel's height easing toward the voice, a change of look
// blended over 600 ms, and the gel rising in over 1.2 s when the pill appears.
import { mixLooks } from "@/ui/glow/borealis-look.ts";
import type { BorealisLook } from "@/ui/glow/borealis-look.ts";

const LOOK_BLEND_SECONDS = 0.6;
const INTRO_SECONDS = 1.2;
// The app eases toward the level by 15% of the gap a frame at 60 frames a second
const LEVEL_KEEP_PER_FRAME = 0.85;
const REFERENCE_FPS = 60;
const CLOCK_RATE = 0.5;
const HALF = 0.5;
// Below this gap the level and height count as arrived (well under one 8-bit shade of the glow)
const SETTLED_EPSILON = 0.002;
const CUBIC = 3;

// The app's ease in and out (cubic), for a change of look and the intro
function easeInOutCubic(amount: number) {
  const clamped = Math.min(Math.max(amount, 0), 1);
  const doubled = clamped * 2;
  if (clamped < HALF) {
    return doubled ** CUBIC * HALF;
  }

  return (doubled - 2) ** CUBIC * HALF + 1;
}

export class BorealisMotion {
  #from: BorealisLook;
  #to: BorealisLook;
  #blendSeconds = LOOK_BLEND_SECONDS;
  #introSeconds = 0;
  #isSettled = false;
  look: BorealisLook;
  time = 0;
  level = 0;
  height: number;

  constructor(look: BorealisLook) {
    this.#from = look;
    this.#to = look;
    this.look = look;
    this.height = look.baseHeight;
  }

  // True once only the slow ambient clock moves: no blend, no intro, the level and height at rest
  get isSettled() {
    return this.#isSettled;
  }

  // The intro's progress, 0 to 1
  get progress() {
    return easeInOutCubic(this.#introSeconds / INTRO_SECONDS);
  }

  // Starts the gel rising again, for the pill coming into view
  restartIntro() {
    this.#introSeconds = 0;
  }

  // Blends to another look from wherever the glow is now
  target(look: BorealisLook) {
    if (look === this.#to) {
      return;
    }

    this.#from = this.look;
    this.#to = look;
    this.#blendSeconds = 0;
  }

  // Moves on by `seconds`, toward `voiceLevel` (0..1); a still clock for reduced motion
  step({ seconds, voiceLevel, isStill }: { seconds: number; voiceLevel: number; isStill: boolean }) {
    this.#blendSeconds = Math.min(this.#blendSeconds + seconds, LOOK_BLEND_SECONDS);
    this.#introSeconds = Math.min(this.#introSeconds + seconds, INTRO_SECONDS);
    const isBlending = this.#blendSeconds < LOOK_BLEND_SECONDS;
    this.look = isBlending
      ? mixLooks({
          from: this.#from,
          to: this.#to,
          amount: easeInOutCubic(this.#blendSeconds / LOOK_BLEND_SECONDS)
        })
      : this.#to;

    const { look } = this;
    const aimedLevel = Math.max(Math.min(1, voiceLevel * look.audioGain), look.audioFloor);
    const aimedHeight = look.baseHeight + (look.maxHeight - look.baseHeight) * aimedLevel;
    const easing = Math.min(Math.max(1 - LEVEL_KEEP_PER_FRAME ** (REFERENCE_FPS * seconds), 0), 1);
    this.level += (aimedLevel - this.level) * easing;
    this.height += (aimedHeight - this.height) * easing;
    this.#isSettled =
      !isBlending &&
      this.#introSeconds >= INTRO_SECONDS &&
      Math.abs(aimedLevel - this.level) < SETTLED_EPSILON &&
      Math.abs(aimedHeight - this.height) < SETTLED_EPSILON;

    if (!isStill) {
      this.time += seconds * look.speed * CLOCK_RATE;
    }
  }
}
