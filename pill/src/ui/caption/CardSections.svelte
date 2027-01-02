<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import LinkChips from "@/ui/caption/LinkChips.svelte";
  import CameraPanel from "@/ui/caption/panels/CameraPanel.svelte";
  import ConnectPanel from "@/ui/caption/panels/connect/ConnectPanel.svelte";
  import VoicePanel from "@/ui/caption/panels/VoicePanel.svelte";
  import { SwapKind, swapOf, swapStep } from "@/ui/caption/section-swap.ts";
  import type { Reached } from "@/ui/caption/section-swap.ts";
  import Transcript from "@/ui/caption/Transcript.svelte";
  import { sectionEnter, sectionLeave } from "@/ui/motion/motion.ts";
  import { untrack } from "svelte";
  import { StackPanel } from "winui-svelte/components";

  interface Props {
    isSetupShown: boolean;
  }

  const { isSetupShown }: Props = $props();

  // One at a time, in the one place they share: the connect card and the voice card each take the card on
  // their own, and the conversation steps aside until they are done
  const Section = {
    CONVERSATION: "conversation",
    VOICES: "voices",
    CONNECT: "connect"
  } as const;

  const section = $derived.by(() => {
    if (isSetupShown) {
      return Section.CONNECT;
    }

    return view.voicePicker === null ? Section.CONVERSATION : Section.VOICES;
  });

  // The card's height glides only from one section to the next. Within one it takes its new height at
  // once: a glide clips what it has not grown to yet, which cut through a line as the reply arrived.
  let reached: Reached<typeof section> = $state.raw({
    section: untrack(() => section),
    isAtRest: true
  });
  const swap = $derived(
    swapOf({
      section,
      reached
    })
  );
  const shown = $derived(swap === SwapKind.LEAVING ? null : section);

  $effect(() => {
    if (swap === SwapKind.RESTING) {
      return;
    }

    const step = swapStep({
      kind: swap,
      section
    });
    const timer = setTimeout(() => {
      reached = step.reached;
    }, step.milliseconds);
    return () => clearTimeout(timer);
  });
</script>

<StackPanel>
  <grid class={swap === SwapKind.RESTING ? "" : "sections-gliding"}>
    {#if shown === Section.CONVERSATION}
      <grid class="shared-place" in:sectionEnter out:sectionLeave>
        <StackPanel>
          <Transcript />
          {#if view.links.length > 0}
            <LinkChips />
          {/if}
        </StackPanel>
      </grid>
    {/if}
    <VoicePanel isShown={shown === Section.VOICES} />
    {#if shown === Section.CONNECT}
      <grid class="shared-place" in:sectionEnter out:sectionLeave>
        <ConnectPanel />
      </grid>
    {/if}
  </grid>
  <CameraPanel isBelowConversation={section === Section.CONVERSATION && view.lines.length > 0} />
</StackPanel>
