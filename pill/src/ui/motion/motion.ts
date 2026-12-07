import { cubicOut } from "svelte/easing";

import { emphasizedAccelerate, emphasizedDecelerate } from "@/ui/motion/easing.ts";

// Googlebook's pill motion (the WPF pill's Motion.cs, which matched it): it rises out of the
// taskbar on the emphasized decelerate curve, and leaves on the accelerate curve with a fade that
// stays linear, so it is visible the whole way down.
export const Motion = {
  ENTER_MILLISECONDS: 400,
  EXIT_MILLISECONDS: 260,
  STANDARD_MILLISECONDS: 200,
  STEPS_MILLISECONDS: 400,
  SWAP_OUT_MILLISECONDS: 100,
  FOLLOW_MILLISECONDS: 90,
  BOUNCE_MILLISECONDS: 100,
  // Measured from Gemini Live's pill on Android (60 fps screen recording): folding is one quick
  // decelerating move of about 0.3 s while the side buttons are gone in about 65 ms; unfolding
  // takes about 0.5 s with the buttons fading in as the capsule widens
  FOLD_MILLISECONDS: 300,
  UNFOLD_MILLISECONDS: 500,
  COLLAPSE_FADE_MILLISECONDS: 32,
  // An icon turning into another (fold, mute): as long as the fold itself
  ICON_MORPH_MILLISECONDS: 300,
  EXPAND_FADE_DELAY_MILLISECONDS: 30,
  MENU_EXIT_MILLISECONDS: 120,
  STAGGER_MILLISECONDS: 60,
  PILL_RISE: 24,
  PILL_SINK: 40,
  PILL_SCALE: 0.96,
  CARD_RISE: 12,
  // How far the conversation sinks, and how small it gets, as it folds into the orb
  CARD_FOLD_DROP: 24,
  CARD_FOLD_SCALE: 0.9,
  LINE_RISE: 8,
  MENU_SINK: 8,
  MENU_SCALE: 0.96,
  BOUNCE_SCALE: 0.9
} as const;

export const REDUCED_MOTION_QUERY = "(prefers-reduced-motion: reduce)";

const SCALE_ORIGIN = "center bottom";
export const MENU_EXIT_STEPS = 8;

export function menuExitAt(progress: number) {
  const eased = emphasizedAccelerate(progress);
  return {
    opacity: 1 - progress,
    sink: eased * Motion.MENU_SINK,
    scale: 1 + (Motion.MENU_SCALE - 1) * eased
  };
}

function riseInOf({ rise, scaleFrom }: { rise: number; scaleFrom: number }) {
  return (_node: Element) => ({
    duration: Motion.ENTER_MILLISECONDS,
    css(progress: number) {
      const eased = emphasizedDecelerate(progress);
      const scale = scaleFrom + (1 - scaleFrom) * eased;
      return `opacity: ${eased}; translate: 0 ${(1 - eased) * rise}px; scale: ${scale}; transform-origin: ${SCALE_ORIGIN}`;
    }
  });
}

function sinkOutOf({ drop, scaleTo }: { drop: number; scaleTo: number }) {
  return (_node: Element) => ({
    duration: Motion.EXIT_MILLISECONDS,
    css(progress: number, left: number) {
      const eased = emphasizedAccelerate(left);
      const scale = 1 + (scaleTo - 1) * eased;
      return `opacity: ${progress}; translate: 0 ${eased * drop}px; scale: ${scale}; transform-origin: ${SCALE_ORIGIN}`;
    }
  });
}

function liftOf({ rise }: { rise: number }) {
  return (_node: Element) => ({
    duration: Motion.STANDARD_MILLISECONDS,
    css(progress: number) {
      const eased = cubicOut(progress);
      return `opacity: ${progress}; translate: 0 ${(1 - eased) * rise}px`;
    }
  });
}

export const pillEnter = riseInOf({
  rise: Motion.PILL_RISE,
  scaleFrom: Motion.PILL_SCALE
});

export const pillExit = sinkOutOf({
  drop: Motion.PILL_SINK,
  scaleTo: Motion.PILL_SCALE
});

export const cardLift = liftOf({ rise: Motion.CARD_RISE });

// How a card grows and shrinks to what it holds
export const HEIGHT_GLIDE = {
  duration: Motion.STANDARD_MILLISECONDS,
  easing: "ease-out"
} as const;

export const lineLift = liftOf({ rise: Motion.LINE_RISE });
