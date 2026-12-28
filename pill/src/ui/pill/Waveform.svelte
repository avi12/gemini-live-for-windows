<script lang="ts">
  import { voice } from "@/lib/voice-level.svelte.ts";
  import WaveBar from "@/ui/pill/WaveBar.svelte";
  import WaveLevel from "@/ui/pill/WaveLevel.svelte";

  // Drawn by the compositor, in CSS alone: each bar has its height once (WaveBar), and the loudness
  // reaches CSS as one of a few steps that scale the whole row (WaveLevel). Nothing ticks in JavaScript,
  // and a step restyles one element, never the bars.
  const BAR_COUNT = 12;
  const LEVEL_STEPS = 4;

  const bars = Array.from({ length: BAR_COUNT }, (_, iBar) => iBar);
  const levelStep = $derived(Math.round(Math.min(1, voice.loudness) * LEVEL_STEPS));
</script>

<WaveLevel {levelStep}>
  <stack-panel class="bar-row">
    {#each bars as index (index)}
      <WaveBar {index} />
    {/each}
  </stack-panel>
</WaveLevel>

<style>
  .bar-row {
    display: flex;
    flex-direction: row;
    gap: 4px;
    align-items: center;
  }
</style>
