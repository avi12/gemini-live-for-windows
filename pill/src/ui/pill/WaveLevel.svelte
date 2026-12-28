<script lang="ts">
  import type { Snippet } from "svelte";

  // The waveform's reach: every bar shares the loudness step, so the whole row scales as one element,
  // a single restyle per step instead of one per bar
  const { levelStep, children }: {
    levelStep: number;
    children: Snippet;
  } = $props();
</script>

<border class="wave-level-{levelStep}">
  {@render children()}
</border>

<style>
  /* One step of a few, scaled on the compositor */
  .wave-level-0,
  .wave-level-1,
  .wave-level-2,
  .wave-level-3,
  .wave-level-4 {
    align-self: center;
    justify-self: center;
    transition: scale 90ms linear;
    transform-origin: center;
  }

  .wave-level-0 {
    scale: 1 0.1;
  }

  .wave-level-1 {
    scale: 1 0.3;
  }

  .wave-level-2 {
    scale: 1 0.55;
  }

  .wave-level-3 {
    scale: 1 0.8;
  }

  .wave-level-4 {
    scale: 1 1;
  }
</style>
