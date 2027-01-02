<script lang="ts">
  import { findSharedDisplayName } from "@/lib/display/display-labels.ts";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { collapse, PILL_WIDTH } from "@/ui/fold/collapse.svelte.ts";
  import { GlyphButtonKind } from "@/ui/glyph/glyph-button.ts";
  import GlyphButton from "@/ui/glyph/GlyphButton.svelte";
  import PillIcon from "@/ui/glyph/PillIcon.svelte";
  import { PillIcon as PillIconShape } from "@/ui/glyph/pill-icons.ts";
  import DisplayMenu from "@/ui/menu/DisplayMenu.svelte";
  import GearMenu from "@/ui/menu/gear/GearMenu.svelte";
  import FoldControl from "@/ui/pill/FoldControl.svelte";
  import PillStatus from "@/ui/pill/PillStatus.svelte";
  import { PillPart, trackPart } from "@/ui/window/places.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";

  const MIN_DISPLAYS_TO_PICK = 2;
  const GLYPH_SIZE = 30;

  const hasDisplayPicker =$derived(view.displays.length >= MIN_DISPLAYS_TO_PICK);

  const micLabel = $derived.by(() => {
    if (view.isMicLocked) {
      return "Microphone off until this card closes";
    }

    if (view.isMuted) {
      return "Unmute microphone";
    }

    return "Mute microphone";
  });

  const micFill = $derived.by(() => {
    if (view.isMuted) {
      return "live-path-muted";
    }

    return "live-path-bare";
  });

  const sharedDisplayName = $derived(
    findSharedDisplayName({
      displays: view.displays,
      sharedDisplayId: view.sharedDisplay
    })
  );

  const shareToolTip = $derived.by(() => {
    const isSharedKnown = hasDisplayPicker && sharedDisplayName !== null;
    if (isSharedKnown) {
      return `Sharing ${sharedDisplayName} • click to change`;
    }

    return "Gemini sees your screen";
  });

  const shareFlyout = $derived.by(() => {
    if (hasDisplayPicker) {
      return displayFlyout;
    }

    return undefined;
  });
</script>

{#snippet displayFlyout()}
  <DisplayMenu />
{/snippet}

{#snippet gearFlyout()}
  <GearMenu />
{/snippet}

{#snippet micButton(column: number)}
  <GlyphButton
    {column}
    glyphSize={GLYPH_SIZE}
    isEnabled={!view.isMicLocked}
    isMuted={view.isMuted}
    kind={GlyphButtonKind.BARE}
    label={micLabel}
    onpress={() => sendAction({ kind: PillActionKind.MUTE })}
    part={PillPart.MIC}
    toolTip={micLabel}
  >
    {#snippet icon()}
      <grid class="mic" class:mic-locked={view.isMicLocked}>
        <PillIcon class={micFill} icon={PillIconShape.MICROPHONE} size={GLYPH_SIZE} />
        {#if view.isMuted}
          <PillIcon class={micFill} icon={PillIconShape.SLASH} size={GLYPH_SIZE} />
        {/if}
      </grid>
    {/snippet}
  </GlyphButton>
{/snippet}

<!-- The capsule takes the size of whichever face shows. Both faces stay built and the hidden one leaves
     the layout (display: none): rebuilding the buttons on each fold cost a tenth of a second of the UI
     thread, mid-glide. The face that comes in fades in. -->
<grid
  class="live-pill pill"
  {@attach trackPart(PillPart.PILL)}
>
  <grid class="face folded" class:live-face-hidden={!collapse.isCollapsed} class:live-face-shown={collapse.isCollapsed}>
    <border class="orb"></border>
  </grid>
  <grid>
    <grid style:width="{PILL_WIDTH}px" class="face unfolded" class:live-face-hidden={collapse.isCollapsed} class:live-face-shown={!collapse.isCollapsed}>
      <!-- Each button sits in a slot that carries its column -->
      <grid style:grid-column="1" class="slot">
        <GlyphButton
          column={0}
          flyout={gearFlyout}
          glyphSize={GLYPH_SIZE}
          kind={GlyphButtonKind.BARE}
          label="Settings"
          part={PillPart.GEAR}
          toolTip="Settings"
        >
          {#snippet icon()}
            <PillIcon class="live-path-bare" icon={PillIconShape.GEAR} size={GLYPH_SIZE} />
          {/snippet}
        </GlyphButton>
      </grid>
      <grid style:grid-column="2" class="slot">
        <GlyphButton
          column={0}
          flyout={shareFlyout}
          glyphSize={GLYPH_SIZE}
          isHitTestVisible={hasDisplayPicker}
          kind={GlyphButtonKind.BARE}
          label="Share"
          part={PillPart.SHARE}
          toolTip={shareToolTip}
        >
          {#snippet icon()}
            <PillIcon class="live-path-bare" icon={PillIconShape.MONITOR} size={GLYPH_SIZE} />
          {/snippet}
        </GlyphButton>
      </grid>
      <PillStatus />
      <grid style:grid-column="4" class="slot">
        {@render micButton(0)}
      </grid>
      <grid style:grid-column="5" class="slot">
        <GlyphButton
          column={0}
          glyphSize={GLYPH_SIZE}
          kind={GlyphButtonKind.BARE}
          label="End (Win+C)"
          onpress={() => sendAction({ kind: PillActionKind.END })}
          part={PillPart.END}
          toolTip="End (Win+C)"
        >
          {#snippet icon()}
            <PillIcon class="live-path-bare" icon={PillIconShape.CLOSE} size={GLYPH_SIZE} />
          {/snippet}
        </GlyphButton>
      </grid>
      <border class="fold-room"></border>
    </grid>
  </grid>
  <FoldControl glyphSize={GLYPH_SIZE} />
</grid>

<style>
  /* Clipped to the capsule by Glow's .glow-and-pill, so the buttons are uncovered from the left as it
     widens and slide back under the edge as it narrows. Flyouts open in their own popup. */
  .pill {
    display: grid;
    height: 76px;
  }

  /* Kept to the capsule's right end while it is narrower than the contents (mid-glide), so the fold
     button stays under the pointer and the rest is uncovered from the left as the capsule grows */
  .face {
    justify-self: end;
    padding: 0 18px;
    column-gap: 12px;
  }

  /* The row keeps its places; the capsule it sits in (Glow.svelte's container) covers and uncovers it */
  .unfolded {
    grid-template-columns: auto auto 1fr auto auto auto;
  }

  /* As wide as the capsule is tall, which makes it a circle */
  .folded {
    grid-template-columns: 1fr;
    min-width: 76px;
  }

  /* The room the fold button takes, which is as wide as the button; pinned to the right end, so it
     stays put while the capsule narrows around it */
  .orb,
  .fold-room {
    align-self: center;
    justify-self: end;
    width: 40px;
    height: 40px;
  }

  .fold-room {
    grid-column: 6;
  }

  .slot {
    align-self: center;
  }

  .mic {
    opacity: 1;
    transition: opacity 200ms ease-out;
  }

  /* As faint as the other disabled controls */
  .mic-locked {
    opacity: 0.38;
  }
</style>
