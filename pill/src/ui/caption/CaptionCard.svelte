<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import { PILL_WIDTH } from "@/ui/fold/collapse.svelte.ts";
  import LinkChips from "@/ui/caption/LinkChips.svelte";
  import { cardDrop, cardLift, Motion } from "@/ui/motion/motion.ts";
  import { fade } from "svelte/transition";
  import CameraPanel from "@/ui/caption/panels/CameraPanel.svelte";
  import ConnectPanel from "@/ui/caption/panels/connect/ConnectPanel.svelte";
  import VoicePanel from "@/ui/caption/panels/VoicePanel.svelte";
  import Transcript from "@/ui/caption/Transcript.svelte";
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
  // The voice card stands alone too, like the connect card
  const isConversationShown = $derived(!isSetupShown && view.voicePicker === null);
  const hasContent = $derived(
    view.lines.length > 0
    || view.links.length > 0
    || isSetupShown
    || view.cameraProblem !== null
    || view.voicePicker !== null
  );</script>

{#snippet body()}
  <!-- The card takes its new height at once: a height glide clips what it has not grown to yet, which
       cut through a line of the conversation as the reply arrived -->
  <border class="live-card">
    <StackPanel>
      <!-- The conversation and the voice card share one place, so closing the voices cross-fades
           them rather than stacking the two for a moment -->
      <grid>
        {#if isConversationShown}
          <grid class="shared-place conversation-place" in:fade={{ duration: Motion.STANDARD_MILLISECONDS }}>
            <StackPanel>
              <Transcript />
              {#if view.links.length > 0}
                <LinkChips />
              {/if}
            </StackPanel>
          </grid>
        {/if}
        <VoicePanel />
      </grid>
      {#if isSetupShown}
        <ConnectPanel />
      {/if}
      <CameraPanel isBelowConversation={isConversationShown && view.lines.length > 0} />
    </StackPanel>
  </border>
{/snippet}

{#if hasContent}
  <grid style:width="{PILL_WIDTH}px" class="card" in:cardLift out:cardDrop>
    {@render body()}
  </grid>
{/if}

<style>
  .card {
    margin-bottom: 16px;
  }
</style>
