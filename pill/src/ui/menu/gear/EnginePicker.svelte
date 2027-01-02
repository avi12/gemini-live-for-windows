<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyoutItem } from "winui-svelte/components";

  // Beside the menu rather than over the rows around the item
  const TOOL_TIP_PLACEMENT = "Left";

  // What Gemini signs in with now; the card this opens is the one place to change it
  const CONNECTIONS = {
    [EngineKind.ANONYMOUS]: {
      glyph: Glyph.ACCOUNT,
      detail: "Now: no account."
    },
    [EngineKind.GOOGLE]: {
      glyph: Glyph.ACCOUNT,
      detail: "Now: your Google account."
    },
    [EngineKind.API_KEY]: {
      glyph: Glyph.KEY,
      detail: "Now: your API key."
    }
  } as const;

  const connection = $derived(CONNECTIONS[view.engine]);
</script>

<MenuFlyoutItem
  onclick={() => sendAction({ kind: PillActionKind.OPEN_CONNECTION })}
  text="Account"
  toolTip="{connection.detail} Choose how Gemini Live connects."
  toolTipPlacement={TOOL_TIP_PLACEMENT}
>
  {#snippet icon()}
    <MenuIcon glyph={connection.glyph} />
  {/snippet}
</MenuFlyoutItem>
