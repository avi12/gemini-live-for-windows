<script lang="ts">
  // One bar of the waveform: its taper comes from its index; its reach is the row's (WaveLevel)
  const { index }: { index: number } = $props();
</script>

<border class="live-wave-bar wave-bar-{index}"></border>

<style>
  /* The taper toward the ends */
  .wave-bar-0,
  .wave-bar-11 {
    height: 22px;
  }

  .wave-bar-1,
  .wave-bar-10 {
    height: 28px;
  }

  .wave-bar-2,
  .wave-bar-9 {
    height: 33px;
  }

  .wave-bar-3,
  .wave-bar-8 {
    height: 36px;
  }

  .wave-bar-4,
  .wave-bar-7 {
    height: 39px;
  }

  .wave-bar-5,
  .wave-bar-6 {
    height: 40px;
  }
</style>
