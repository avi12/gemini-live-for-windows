<script lang="ts">
  import type { Glyph } from "@/ui/glyph/glyphs.ts";
  import { FontIcon } from "winui-svelte/components";

  interface Props {
    glyph: Glyph;
  }

  const props: Props = $props();
</script>

<!-- A menu item's icon: decoration, as the item's text is what a screen reader names it by -->
<FontIcon class="live-icon" automationAccessibilityView="Raw" glyph={props.glyph} />
