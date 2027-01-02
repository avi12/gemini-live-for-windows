import { z } from "@gemini-live/protocol/zod";
import { createGuard, VOID_METHOD_SCHEMA } from "@gemini-live/protocol/zod-guard";
import { untrack } from "svelte";

import { EMPHASIZED_ACCELERATE_CSS, EMPHASIZED_DECELERATE_CSS } from "@/ui/motion/easing.ts";
import { Motion } from "@/ui/motion/motion.ts";
import { isShowMoving, ShowPhase } from "@/ui/window/show/show-phase.ts";

// Googlebook's pill motion (the WPF pill's Motion.cs, which matched it): it rises out of the taskbar on
// the emphasized decelerate curve, and sinks back on the accelerate curve, scaling about its bottom.
// The bottom is the container's transform-origin in its stylesheet (PillWindow.svelte), not a keyframe
// value: an origin in the keyframes kept the animation off the composition thread, where it drew its
// start pose and then its end, nothing between.
const SHOWN = {
  opacity: 1,
  translate: "0px 0px",
  scale: "1"
};

const RISING_FROM = {
  opacity: 0,
  translate: `0px ${Motion.PILL_RISE}px`,
  scale: String(Motion.PILL_SCALE)
};

const SUNK = {
  opacity: 0,
  translate: `0px ${Motion.PILL_SINK}px`,
  scale: String(Motion.PILL_SCALE)
};

// What the pill plays in each phase; at rest, the pose it is built in
const PLAYS = {
  [ShowPhase.HIDDEN]: {
    keyframes: [SUNK, SUNK],
    timing: {
      duration: 0
    }
  },
  [ShowPhase.RISING]: {
    keyframes: [RISING_FROM, SHOWN],
    timing: {
      duration: Motion.ENTER_MILLISECONDS,
      easing: EMPHASIZED_DECELERATE_CSS
    }
  },
  [ShowPhase.RESTING]: {
    keyframes: [SHOWN, SHOWN],
    timing: {
      duration: 0
    }
  },
  [ShowPhase.SINKING]: {
    keyframes: [SHOWN, SUNK],
    timing: {
      duration: Motion.EXIT_MILLISECONDS,
      easing: EMPHASIZED_ACCELERATE_CSS
    }
  }
} as const;

const isShowable = createGuard(
  z.looseObject({
    animate: z.function({
      input: [z.array(z.looseObject({})), z.looseObject({})],
      output: z.looseObject({
        cancel: VOID_METHOD_SCHEMA,
        finished: z.promise(z.unknown())
      })
    })
  })
);

interface PillShowOptions {
  /** The phase the pill's show or hide is in. */
  readonly readPhase: () => ShowPhase;
  /** Called once the phase's motion is over: it played to its end, or the pill was built again. */
  readonly onSettled: () => void;
}

/**
 * An attachment for the pill's container, which is built once and kept: each show plays the rise on it
 * and each hide the sink, and it holds the pose each one ends in. Building the pill anew on every show
 * (a Svelte `in:` on a block that mounts with it) spent the rise drawing it, so the window showed
 * nothing until the pill appeared at rest.
 *
 * @param options - Where the phase is read, and who is told that its motion is over.
 * @returns The attachment, and `follow` to call when the phase changes.
 */
export function pillShowMotion({ readPhase, onSettled }: PillShowOptions) {
  const stage: {
    node: object | undefined;
    // What was played last, and for which phase: it holds its end until the next one
    played:
      | {
          phase: ShowPhase;
          animation: { cancel(): void };
        }
      | undefined;
  } = {
    node: undefined,
    played: undefined
  };

  function play(phase: ShowPhase) {
    const { node } = stage;
    // Asked before the pill was built: it plays as soon as it is (attach)
    const isPlayable = node !== undefined && isShowable(node);
    if (!isPlayable) {
      return;
    }

    stage.played?.animation.cancel();
    const { keyframes, timing } = PLAYS[phase];
    const animation = node.animate([...keyframes], {
      ...timing,
      fill: "forwards"
    });
    stage.played = {
      phase,
      animation
    };

    if (!isShowMoving(phase)) {
      return;
    }

    animation.finished.then(
      () => {
        if (stage.played?.animation === animation) {
          onSettled();
        }
      },
      // Cancelled: a newer show or hide took over, and it settles by itself
      () => undefined
    );
  }

  function attach(node: object) {
    stage.node = node;

    // Built anew (the theme changed) in the middle of a motion, which went with the old pill: this one
    // starts where that was heading
    const isCutOff = stage.played?.phase === untrack(readPhase);
    if (isCutOff) {
      onSettled();
    }

    play(untrack(readPhase));

    return () => {
      stage.played?.animation.cancel();
      stage.node = undefined;
    };
  }

  function follow(phase: ShowPhase) {
    if (isShowMoving(phase)) {
      play(phase);
    }
  }

  return {
    attach,
    follow
  };
}
