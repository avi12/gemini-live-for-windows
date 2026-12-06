<script lang="ts">
  import { type Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import { Button, FontIcon, PathIcon, StackPanel, TextBlock } from "winui-svelte/components";

  interface Props {
    glyph: Glyph;
    name: string;
    // The one line saying what choosing it means, shown under its name
    detail: string;
    // What pressing it does, read after its name by a screen reader
    helpText: string;
    onclick: () => void;
    // Its steps are open beneath it
    isOpen: boolean;
    // It is the way Gemini Live is connected by right now
    isActive: boolean;
  }

  const props: Props = $props();
</script>

<!-- The whole row presses: its name and line are its accessible name, the icon is decoration -->
<Button
  class="live-choice"
  automationHelpText={props.helpText}
  automationLandmarkType="Custom"
  automationName="{props.name}{props.isActive ? ', in use' : ''}. {props.detail}"
  horizontalAlignment="Stretch"
  horizontalContentAlignment="Stretch"
  isTabStop={true}
  onclick={props.onclick}
>
  <grid class="choice-face">
    <border class="live-choice-icon-box choice-icon">
      <FontIcon
        class="live-icon live-choice-icon"
        automationAccessibilityView="Raw"
        glyph={props.glyph}
        horizontalAlignment="Center"
        verticalAlignment="Center"
      />
    </border>
    <StackPanel gridColumn={1} verticalAlignment="Center">
      <stack-panel class="choice-title">
        <TextBlock class="live-choice-name" automationAccessibilityView="Raw" text={props.name} />
        {#if props.isActive}
          <border class="live-in-use" automationAccessibilityView="Raw" verticalAlignment="Center">
            <TextBlock class="live-in-use-text" text="In use" />
          </border>
        {/if}
      </stack-panel>
      <TextBlock
        class="live-supporting-text"
        automationAccessibilityView="Raw"
        text={props.detail}
        textWrapping="Wrap"
      />
    </StackPanel>
    <!-- Says the row opens steps beneath it, not an immediate action; down while they are open -->
    <PathIcon
      class="live-choice-chevron"
      automationAccessibilityView="Raw"
      data={props.isOpen ? GlyphPath.CHEVRON_EXPANDED : GlyphPath.CHEVRON_RIGHT}
      gridColumn={2}
      verticalAlignment="Center"
    />
  </grid>
</Button>

<style>
  /* The icon, the text taking what is left, and the chevron at the row's end: 12 px apart */
  .choice-face {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    width: 100%;
    column-gap: 12px;
  }

  .choice-icon {
    grid-column: 1;
  }

  /* The name, and beside it the tag of the way in use */
  .choice-title {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }
</style>
