<script lang="ts">
  import { view } from "@/lib/view.svelte.ts";
  import { voice } from "@/lib/voice-level.svelte.ts";
  import { Motion } from "@/ui/motion/motion.ts";
  import Waveform from "@/ui/pill/Waveform.svelte";
  import { LiveStatus } from "@gemini-live/protocol/view";
  import { LivePriority, liveRegion } from "winui-svelte/accessibility";
  import { fade } from "svelte/transition";
  import { TextBlock } from "winui-svelte/components";

  // The pill's middle: the waveform while it listens, otherwise the status in words, with its detail
  // as the tool tip
  const isListening = $derived(view.status === LiveStatus.LISTENING);
  // While it listens and nobody speaks, the pill invites a request, as Gemini Live does; the waveform
  // shows once there is speech to follow, and stays a moment after it so a pause does not flicker it
  // 0.2 on the 0..1 decibel scale is about -46 dBFS: above room noise, below speech (0.3 and up)
  const SPEECH_LEVEL = 0.2;
  const WAVEFORM_HOLD_MILLISECONDS = 900;
  let isSpeechRecent = $state(false);
  let hold: NodeJS.Timeout | undefined;

  // Only more speech starts the hold over: quiet lets it run out. Stopped by the quiet as well, the
  // waveform stayed for good after the first word.
  $effect(() => {
    const isSpeech = voice.loudness > SPEECH_LEVEL;
    if (!isSpeech) {
      return;
    }

    isSpeechRecent = true;
    clearTimeout(hold);
    hold = setTimeout(() => {
      isSpeechRecent = false;
    }, WAVEFORM_HOLD_MILLISECONDS);
  });

  $effect(() => () => clearTimeout(hold));

  const isShowingWaveform = $derived(isListening && isSpeechRecent);
  const statusText = $derived(isListening ? "Ask Gemini" : view.status);
  const middleKey = $derived(isShowingWaveform ? "waveform" : statusText);
  // A stopped or unconfigured Gemini interrupts; every other change of status waits its turn
  const isFailure = $derived(view.status === LiveStatus.STOPPED || view.status === LiveStatus.NEEDS_SETUP);
  const statusPriority = $derived.by(() => {
    if (isFailure) {
      return LivePriority.ASSERTIVE;
    }

    return LivePriority.POLITE;
  });
  const isDetailEmpty = $derived(view.statusDetail === "");

  const statusDetail = $derived.by(() => {
    if (isDetailEmpty) {
      return undefined;
    }

    return view.statusDetail;
  });
</script>

<grid class="middle" toolTip={statusDetail}>
  {#key middleKey}
    <border
      class="status"
      in:fade={{
        delay: Motion.SWAP_OUT_MILLISECONDS,
        duration: Motion.STANDARD_MILLISECONDS
      }}
      out:fade={{ duration: Motion.SWAP_OUT_MILLISECONDS }}
    >
      {#if isShowingWaveform}
        <Waveform />
      {:else}
        <TextBlock
          class="pill-status-text"
          {@attach liveRegion({ priority: statusPriority })}
          automationId="pill-status"
        >{statusText}</TextBlock>
      {/if}
    </border>
  {/key}
</grid>

<style>
  .middle {
    grid-column: 3;
    align-self: center;
  }

  .status {
    justify-self: center;
  }

  .pill-status-text {
    text-overflow: ellipsis;
  }
</style>
