<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import { Button, FontIcon, PathIcon, TextBlock } from "winui-svelte/components";

  interface Props {
    name: string;
    description: string;
    isPicked: boolean;
    isPlaying: boolean;
  }

  const { name, description, isPicked, isPlaying }: Props = $props();
</script>

<!-- One voice of the list: the voice itself, which picks it, and its speaker, which plays it -->
<grid class="voice-line">
  <Button
    class={isPicked ? "live-voice live-voice-picked" : "live-voice"}
    automationHelpText={description}
    automationName="{name}{isPicked ? ', selected' : ''}"
    gridColumn={0}
    onclick={() =>
      sendAction({
        kind: PillActionKind.SELECT_VOICE,
        voice: name
      })}
  >
    <grid class="voice-row">
      <TextBlock class="live-voice-name" automationAccessibilityView="Raw" verticalAlignment="Center">{name}</TextBlock>
      {#if isPicked}
        <FontIcon
          class="live-icon live-voice-check"
          automationAccessibilityView="Raw"
          glyph={Glyph.CHECK}
          horizontalAlignment="Right"
        />
      {/if}
    </grid>
  </Button>
  <Button
    class="live-voice-speaker"
    automationHelpText="Plays {name}"
    automationName="Preview {name}{isPlaying ? ', playing' : ''}"
    gridColumn={1}
    onclick={() =>
      sendAction({
        kind: PillActionKind.PREVIEW_VOICE,
        voice: name
      })}
  >
    <!-- The playing fill sits inside the button, where its hover and press colours can't cover it -->
    <border class={isPlaying ? "voice-speaker-disc voice-speaker-disc-playing" : "voice-speaker-disc"}>
      <PathIcon
        class={isPlaying ? "live-voice-speaker-icon live-voice-speaker-icon-playing" : "live-voice-speaker-icon"}
        automationAccessibilityView="Raw"
        data={GlyphPath.VOLUME_UP}
        horizontalAlignment="Center"
        verticalAlignment="Center"
      />
    </border>
  </Button>
</grid>
