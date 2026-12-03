<script lang="ts">
  import VisualSourceItems from "./VisualSourceItems.svelte";
  import EnginePicker from "./EnginePicker.svelte";
  import { menuOf } from "@/ui/menu/menu.svelte.ts";
  import MicrophoneItems from "./MicrophoneItems.svelte";
  import UpdateItems from "./UpdateItems.svelte";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyout, MenuFlyoutItem, MenuFlyoutSeparator } from "winui-svelte/components";

  const menu = menuOf();
  const isCameraShown = $derived(view.engine === EngineKind.GOOGLE);

  let isOpen = $state(false);

  function setOpen(isNowOpen: boolean) {
    isOpen = isNowOpen;

    if (isNowOpen) {
      sendAction({ kind: PillActionKind.REFRESH_MICROPHONES });
    }
  }
</script>

{#key menu.generation}
  <MenuFlyout {...menu.props} {@attach menu.attach} bind:open={() => isOpen, setOpen}>
    <MicrophoneItems />
    {#if isCameraShown}
      <MenuFlyoutSeparator />
      <VisualSourceItems />
    {/if}
    <MenuFlyoutSeparator />
    <EnginePicker />
    <MenuFlyoutSeparator />
    <UpdateItems />
    <MenuFlyoutItem onclick={() => sendAction({ kind: PillActionKind.QUIT })} text="Quit Gemini Live">
      {#snippet icon()}
        <MenuIcon glyph={Glyph.POWER} />
      {/snippet}
    </MenuFlyoutItem>
  </MenuFlyout>
{/key}
