<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import { panelFold } from "@/ui/motion/motion.ts";
  import { control } from "winui-svelte";
  import { Button, FontIcon, PathIcon, ScrollViewer, StackPanel, TextBlock } from "winui-svelte/components";

  // The Gemini app's "Choose a voice" screen: its voices as a list, the one picked wearing a check;
  // picking plays its sample, and only Confirm keeps it
  const picker = $derived(view.voicePicker);

  // A row's height, as theme.css gives it
  const ROW_HEIGHT = 44;

  interface ScrollerControl {
    readonly extentHeight: number;
    changeView(...view: [null, number, null, boolean]): boolean;
    onLayoutUpdated(callback: () => void): () => void;
  }

  // The list opens at the voice picked, as the app's does, and then stays where it is scrolled to.
  // The voices load after the list opens, so it waits for the scroller to hold all their rows: a
  // scroll asked of it sooner is held short of a voice far down
  function openAtPicked(scroller: ScrollerControl) {
    const stop = scroller.onLayoutUpdated(() => {
      const voices = picker?.voices ?? [];
      const index = voices.findIndex(voice => voice.name === picker?.shown);
      const isListLaidOut = scroller.extentHeight >= voices.length * ROW_HEIGHT;
      const isTooSoon = index < 0 || !isListLaidOut;
      if (isTooSoon) {
        return;
      }

      stop();
      scroller.changeView(null, index * ROW_HEIGHT, null, true);
    });
    return stop;
  }
</script>

{#if picker}
  <grid class="shared-place" out:panelFold>
    <StackPanel class="voice-picker">
      <TextBlock class="live-label voice-title" automationHeadingLevel="Level2">Choose a voice</TextBlock>
      {#if picker.problem}
        <TextBlock class="live-supporting-text voice-note" automationLiveSetting="Assertive">{picker.problem}</TextBlock>
      {:else if picker.voices.length === 0}
        <TextBlock class="live-supporting-text voice-note">Loading voices…</TextBlock>
      {/if}
      <ScrollViewer
        class="voices"
      {@attach control<ScrollerControl>(openAtPicked)}
        horizontalScrollBarVisibility="Disabled"
        verticalScrollBarVisibility="Auto"
      >
        <StackPanel class="voice-list">
          {#each picker.voices as voice (voice.name)}
            {@const isPicked = voice.name === picker.shown}
            {@const isPlaying = voice.name === picker.playing}
            <grid class="voice-line">
              <Button
                class={isPicked ? "live-voice live-voice-picked" : "live-voice"}
                automationHelpText={voice.description}
                automationName="{voice.name}{isPicked ? ', selected' : ''}"
                gridColumn={0}
                onclick={() =>
                  sendAction({
                    kind: PillActionKind.SELECT_VOICE,
                    voice: voice.name
                  })}
              >
                <grid class="voice-row">
                  <TextBlock class="live-voice-name" automationAccessibilityView="Raw" verticalAlignment="Center">{voice.name}</TextBlock>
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
                automationHelpText="Plays {voice.name}"
                automationName="Preview {voice.name}{isPlaying ? ', playing' : ''}"
                gridColumn={1}
                onclick={() =>
                  sendAction({
                    kind: PillActionKind.PREVIEW_VOICE,
                    voice: voice.name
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
          {/each}
        </StackPanel>
      </ScrollViewer>
      <stack-panel class="voice-actions">
        <Button
          class="live-chip"
          automationHelpText="Closes without changing the voice"
          onclick={() => sendAction({ kind: PillActionKind.CLOSE_VOICES })}
        >
          Cancel
        </Button>
        <Button
          class="live-confirm"
          automationHelpText="Makes this Gemini's voice"
          isEnabled={picker.shown !== null}
          onclick={() => {
            if (picker.shown !== null) {
              sendAction({
                kind: PillActionKind.USE_VOICE,
                voice: picker.shown
              });
            }
          }}
        >
          Confirm
        </Button>
      </stack-panel>
    </StackPanel>
  </grid>
{/if}
