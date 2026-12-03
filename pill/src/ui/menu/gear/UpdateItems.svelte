<script lang="ts">
  import { describeUpdateEntry } from "@/lib/update-entry.ts";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyoutItem, ToggleMenuFlyoutItem } from "winui-svelte/components";

  const { update } = $derived(view);
  const entry = $derived(update === null ? null : describeUpdateEntry(update));
</script>

{#if entry !== null && update !== null}
  <MenuFlyoutItem onclick={() => sendAction({ kind: entry.kind })} text={entry.text}>
    {#snippet icon()}
      <MenuIcon glyph={entry.glyph} />
    {/snippet}
  </MenuFlyoutItem>
  <ToggleMenuFlyoutItem
    isChecked={update.isAutoUpdateOn}
    onclick={() => sendAction({
      kind: PillActionKind.SET_AUTO_UPDATE,
      isOn: !update.isAutoUpdateOn
    })}
    text="Check for updates automatically"
  >
    {#snippet icon()}
      <MenuIcon glyph={Glyph.SCHEDULE} />
    {/snippet}
  </ToggleMenuFlyoutItem>
{/if}
