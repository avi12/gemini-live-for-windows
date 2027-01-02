<script lang="ts">
  import type { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import { FontIcon, PathIcon } from "winui-svelte/components";

  interface Props {
    glyph?: Glyph | undefined;
    // An icon the font does not hold, drawn in place of the glyph
    path?: (typeof GlyphPath)[keyof typeof GlyphPath] | undefined;
  }

  const props: Props = $props();
</script>

<!-- A menu item's icon: decoration, as the item's text is what a screen reader names it by -->
{#if props.path}
  <PathIcon class="live-icon" automationAccessibilityView="Raw" data={props.path} />
{:else if props.glyph}
  <FontIcon class="live-icon" automationAccessibilityView="Raw" glyph={props.glyph} />
{/if}
