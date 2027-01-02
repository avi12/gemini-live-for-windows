<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import CardSections from "@/ui/caption/CardSections.svelte";
  import { PILL_WIDTH } from "@/ui/fold/collapse.svelte.ts";
  import { cardDrop, cardLift } from "@/ui/motion/motion.ts";

  // The connect card (the ways to connect, the chosen one opened beneath its row) shows while a
  // session is missing or when the settings menu asks
  const isSetupShown = $derived(
    view.isConnectionOpen
    || view.isKeyPromptShown
    || view.isSigningIn
  );
  const hasContent = $derived(
    view.lines.length > 0
    || view.links.length > 0
    || isSetupShown
    || view.cameraProblem !== null
    || view.voicePicker !== null
  );
</script>

{#if hasContent}
  <grid style:width="{PILL_WIDTH}px" class="card" in:cardLift out:cardDrop>
    <border class="live-card">
      <CardSections {isSetupShown} />
    </border>
  </grid>
{/if}

<style>
  .card {
    margin-bottom: 16px;
  }
</style>
