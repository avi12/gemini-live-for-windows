<script lang="ts">
  import { menuOf } from "./menu.svelte.ts";
  import { sendAction } from "@/lib/view.svelte.ts";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyout, MenuFlyoutItem } from "winui-svelte/components";
  interface Props {
    uri: string;
  }

  const props: Props = $props();
  const menu = menuOf();
</script>

{#key menu.generation}
  <MenuFlyout {...menu.props} {@attach menu.attach}>
    <MenuFlyoutItem
      onclick={() => sendAction({
        kind: PillActionKind.OPEN_LINK,
        uri: props.uri
      })}
      text="Open link"
    >
      {#snippet icon()}
        <MenuIcon glyph={Glyph.LAUNCH} />
      {/snippet}
    </MenuFlyoutItem>
    <MenuFlyoutItem
      onclick={() => sendAction({
        kind: PillActionKind.COPY_TEXT,
        text: props.uri
      })}
      text="Copy link address"
    >
      {#snippet icon()}
        <MenuIcon glyph={Glyph.COPY} />
      {/snippet}
    </MenuFlyoutItem>
  </MenuFlyout>
{/key}
