<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import VoiceRow from "@/ui/caption/panels/VoiceRow.svelte";
  import GoogleLogo from "@/ui/caption/panels/connect/steps/GoogleLogo.svelte";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import { sectionEnter, sectionLeave } from "@/ui/motion/motion.ts";
  import { control } from "winui-svelte";
  import { Button, PathIcon, ProgressRing, ScrollViewer, StackPanel, TextBlock } from "winui-svelte/components";

  interface Props {
    // Its turn in the card: the section before it has given way
    isShown: boolean;
  }

  const { isShown }: Props = $props();

  // The Gemini app's "Choose a voice" screen: its voices as a list, the one picked wearing a check;
  // picking plays its sample, and only Confirm keeps it
  const picker = $derived(view.voicePicker);
  // A Google account has more voices. While Live runs on one, they are in the list already, unless Google
  // has ended its sign-in; a key has no more to add
  const canAddVoices = $derived(
    !picker?.isTrial
    && (view.engine === EngineKind.ANONYMOUS || (view.engine === EngineKind.GOOGLE && !view.isSignedIn))
  );

  // A row's height, as theme.css gives it
  const ROW_HEIGHT = 44;
  // The logo's size, whose place the ring takes
  const RING_SIZE = 18;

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

<!-- Google's logo says where they come from, signed in or not; a ring turns in its place while the
     sign-in window waits for the person -->
{#snippet googleIcon()}
  {#if picker?.isAdding}
    <ProgressRing automationAccessibilityView="Raw" height={RING_SIZE} isActive={true} width={RING_SIZE} />
  {:else}
    <GoogleLogo />
  {/if}
{/snippet}

{#if picker && isShown}
  <grid class="shared-place" in:sectionEnter out:sectionLeave>
    <StackPanel class="voice-picker">
      <grid class="voice-row">
        <TextBlock class="live-label voice-title" automationHeadingLevel="Level2" verticalAlignment="Center">Choose a voice</TextBlock>
        <Button
          class="live-voice-speaker voice-refresh"
          automationHelpText="Asks Google for its voices again"
          automationName="Refresh voices{picker.isRefreshing ? ', refreshing' : ''}"
          horizontalAlignment="Right"
          onclick={() => sendAction({ kind: PillActionKind.REFRESH_VOICES })}
        >
          <PathIcon
            class={picker.isRefreshing ? "live-voice-speaker-icon voice-refresh-turning" : "live-voice-speaker-icon"}
            automationAccessibilityView="Raw"
            data={GlyphPath.REFRESH}
            horizontalAlignment="Center"
            verticalAlignment="Center"
          />
        </Button>
      </grid>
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
            <VoiceRow
              name={voice.name}
              description={voice.description}
              isPicked={voice.name === picker.shown}
              isPlaying={voice.name === picker.playing}
            />
          {/each}
        </StackPanel>
      </ScrollViewer>
      {#if picker.isTrial}
        <TextBlock class="live-supporting-text voice-note">If you confirm one of the added voices, Gemini Live switches to your Google account.</TextBlock>
      {/if}
      {#if canAddVoices}
        <ChipButton
          glyph={Glyph.ACCOUNT}
          helpText={picker.isAdding
            ? "Brings the Google sign-in window to the front"
            : "Uses your Google account, which has more of Gemini's voices. Without one, opens the Google sign-in window"}
          icon={googleIcon}
          label={picker.isAdding ? "Waiting for you to sign in…" : "Add more voices"}
          onclick={() => sendAction({ kind: PillActionKind.ADD_VOICES })}
        />
      {/if}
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
