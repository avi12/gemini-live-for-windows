import { untrack } from "svelte";

import { measureParts } from "@/ui/window/places.svelte.ts";
import { pillShowMotion } from "@/ui/window/show/pill-show.ts";
import { nextShowPhase, ShowEvent, ShowPhase } from "@/ui/window/show/show-phase.ts";

/**
 * The pill's show and hide: the phase it is in, which the window and its region follow, and the motion
 * that plays for it. Call it while a component initializes.
 *
 * @returns The phase, `tell` to call with what happens, and the attachment for the pill's container.
 */
export function pillShow() {
  let phase: ShowPhase = $state(ShowPhase.HIDDEN);

  function change(event: ShowEvent) {
    const next = nextShowPhase({
      phase,
      event
    });
    const isArriving = next !== phase && next === ShowPhase.RESTING;
    if (isArriving) {
      // The rise ran no layout pass, so the places are still where it started
      measureParts();
    }

    phase = next;
  }

  // The only place the phase changes. Untracked, or an effect that tells would run again on its own answer.
  function tell(event: ShowEvent) {
    untrack(() => change(event));
  }

  const motion = pillShowMotion({
    readPhase: () => phase,
    onSettled: () => tell(ShowEvent.SETTLED)
  });

  // In an effect, so the window is on screen by the time the rise starts in it
  $effect(() => {
    motion.follow(phase);
  });

  return {
    get phase() {
      return phase;
    },
    tell,
    attach: motion.attach
  };
}
