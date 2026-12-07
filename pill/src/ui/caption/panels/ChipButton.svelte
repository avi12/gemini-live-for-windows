<script lang="ts">
  import type { Snippet } from "svelte";
  import type { Glyph } from "@/ui/glyph/glyphs.ts";
  import { Button, FontIcon, TextBlock } from "winui-svelte/components";

  interface Props {
    glyph: Glyph;
    // Drawn in place of the glyph when the chip wears a picture (a logo)
    icon?: Snippet;
    label: string;
    // What pressing it does, read after its name by a screen reader
    helpText: string;
    onclick: () => void;
    // A chip that can't be pressed now (default: it can)
    isEnabled?: boolean;
  }

  const props: Props = $props();
</script>

<!-- An M3 assist chip: its label is its accessible name, the icon is decoration. A change of label (a
     path copied) is announced politely. -->
<Button
  class="live-chip"
  automationHelpText={props.helpText}
  automationName={props.label}
  horizontalAlignment="Left"
  isEnabled={props.isEnabled ?? true}
  onclick={props.onclick}
>
  <stack-panel class="chip-face">
    {#if props.icon}
      {@render props.icon()}
    {:else}
      <FontIcon class="live-icon chip-icon" automationAccessibilityView="Raw" glyph={props.glyph} verticalAlignment="Center" />
    {/if}
    <TextBlock automationLiveSetting="Polite" verticalAlignment="Center">{props.label}</TextBlock>
  </stack-panel>
</Button>

<style>
  /* An icon 8 px from its label */
  .chip-face {
    display: flex;
    flex-direction: row;
    align-items: center;
    gap: 8px;
  }

  .chip-icon {
    font-size: 18px;
  }
</style>
