<script lang="ts">
  import type { Glyph } from "@/ui/glyph/glyphs.ts";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyoutItem } from "winui-svelte/components";

  interface Props {
    title: string;
    glyph: Glyph;
  }

  const props: Props = $props();
</script>

<!-- A section's title: a heading to a screen reader, which can jump between sections by it -->
<MenuFlyoutItem class="menu-header" automationHeadingLevel="Level3" isEnabled={false} text={props.title}>
  {#snippet icon()}
    <MenuIcon glyph={props.glyph} />
  {/snippet}
</MenuFlyoutItem>

<style>
  .menu-header {
    font-weight: 500;
    font-size: 12px;
  }
</style>
