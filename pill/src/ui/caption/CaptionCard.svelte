<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import { PILL_WIDTH } from "@/ui/fold/collapse.svelte.ts";
  import LinkChips from "@/ui/caption/LinkChips.svelte";
  import { cardLift, HEIGHT_GLIDE } from "@/ui/motion/motion.ts";
  import CameraPanel from "@/ui/caption/panels/CameraPanel.svelte";
  import ConnectPanel from "@/ui/caption/panels/connect/ConnectPanel.svelte";
  import Transcript from "@/ui/caption/Transcript.svelte";
  import { glideHeight } from "winui-svelte";
  import { StackPanel } from "winui-svelte/components";

  // The connect card (the ways to connect, the chosen one opened beneath its row) shows while a
  // session is missing or when the settings menu asks. It takes the card on its own: the conversation
  // so far steps aside until it is done or closed, rather than pile above it
  const isSetupShown = $derived(
    view.isExtensionNeeded
    || view.isKeyPromptShown
    || view.extensionSetup !== null
    || view.isSigningIn
  );
  const isConversationShown = $derived(!isSetupShown);
  const hasContent = $derived(
    view.lines.length > 0
    || view.links.length > 0
    || isSetupShown
    || view.cameraProblem !== null
  );
</script>

{#snippet body()}
  <!-- The connect card grows by the steps' own glide, which pushes the ways below them down. Gliding the
       whole card too clipped its lower rows while it grew upward from the pill. -->
  <border class="live-card" {@attach isSetupShown ? undefined : glideHeight(HEIGHT_GLIDE)}>
  <StackPanel>
    {#if isConversationShown}
      <Transcript />
      {#if view.links.length > 0}
        <LinkChips />
      {/if}
    {/if}
    {#if isSetupShown}
      <ConnectPanel />
    {/if}
    <CameraPanel isBelowConversation={isConversationShown && view.lines.length > 0} />
  </StackPanel>
</border>
{/snippet}

{#if hasContent}
  <grid style:width="{PILL_WIDTH}px" class="card" in:cardLift>
    {@render body()}
  </grid>
{/if}

<style>
  .card {
    margin-bottom: 16px;
  }
</style>
