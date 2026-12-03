<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import { PILL_WIDTH } from "@/ui/fold/collapse.svelte.ts";
  import LinkChips from "@/ui/caption/LinkChips.svelte";
  import { cardLift, Motion } from "@/ui/motion/motion.ts";
  import CameraPanel from "@/ui/caption/panels/CameraPanel.svelte";
  import ExtensionPanel from "@/ui/caption/panels/ExtensionPanel.svelte";
  import KeyPanel from "@/ui/caption/panels/KeyPanel.svelte";
  import Transcript from "@/ui/caption/Transcript.svelte";
  import { glideHeight } from "winui-svelte";
  import { StackPanel } from "winui-svelte/components";

  // Set up while missing, or on request from the settings menu
  const isExtensionShown = $derived(view.isExtensionNeeded || view.extensionSetup !== null);
  // A setup step (the extension, the API key) takes the card on its own: the conversation so far steps
  // aside until it is done or closed, rather than pile above the steps
  const isSetupShown = $derived(isExtensionShown || view.isKeyPromptShown);
  const isConversationShown = $derived(!isSetupShown);
  const hasContent = $derived(
    view.lines.length > 0
    || view.links.length > 0
    || isSetupShown
    || view.cameraProblem !== null
  );
</script>

{#if hasContent}
  <grid style:width="{PILL_WIDTH}px" class="card" in:cardLift>
    <border
      class="live-card"
      {@attach glideHeight({
        duration: Motion.STANDARD_MILLISECONDS,
        easing: "ease-out"
      })}
    >
      <StackPanel>
        {#if isConversationShown}
          <Transcript />
          {#if view.links.length > 0}
            <LinkChips />
          {/if}
        {/if}
        {#if isExtensionShown}
          <ExtensionPanel />
        {/if}
        {#if view.isKeyPromptShown}
          <KeyPanel />
        {/if}
        <CameraPanel isBelowConversation={isConversationShown && view.lines.length > 0} />
      </StackPanel>
    </border>
  </grid>
{/if}

<style>
  .card {
    margin-bottom: 16px;
  }
</style>
