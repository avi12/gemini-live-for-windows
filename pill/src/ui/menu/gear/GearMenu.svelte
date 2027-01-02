<script lang="ts">
  import VisualSourceItems from "./VisualSourceItems.svelte";
  import EnginePicker from "./EnginePicker.svelte";
  import { menuOf } from "@/ui/menu/menu.svelte.ts";
  import DeviceMenu from "./DeviceMenu.svelte";
  import UpdateItems from "./UpdateItems.svelte";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyout, MenuFlyoutItem, MenuFlyoutSeparator } from "winui-svelte/components";

  const menu = menuOf();
  const isCameraShown = $derived(view.engine === EngineKind.GOOGLE);

  let isOpen = $state(false);

  function setOpen(isNowOpen: boolean) {
    isOpen = isNowOpen;

    if (isNowOpen) {
      sendAction({ kind: PillActionKind.REFRESH_AUDIO_DEVICES });
    }
  }
</script>

{#key menu.generation}
  <MenuFlyout {...menu.props} {@attach menu.attach} bind:open={() => isOpen, setOpen}>
    <DeviceMenu
      chosenId={view.microphoneId}
      devices={view.microphones}
      glyph={Glyph.MICROPHONE}
      onchoose={microphoneId => sendAction({
        kind: PillActionKind.SET_MICROPHONE,
        microphoneId
      })}
      title="Microphone"
    />
    <DeviceMenu
      chosenId={view.speakerId}
      devices={view.speakers}
      onchoose={speakerId => sendAction({
        kind: PillActionKind.SET_SPEAKER,
        speakerId
      })}
      path={GlyphPath.VOLUME_UP}
      title="Speaker"
    />
    {#if isCameraShown}
      <MenuFlyoutSeparator />
      <VisualSourceItems />
    {/if}
    <MenuFlyoutSeparator />
    <EnginePicker />
    <!-- Gemini's own voices, with or without an account; the public API has others -->
    {#if view.engine !== EngineKind.API_KEY}
      <MenuFlyoutItem onclick={() => sendAction({ kind: PillActionKind.OPEN_VOICES })} text="Choose Gemini's voice">
        {#snippet icon()}
          <MenuIcon glyph={Glyph.HEADSET} />
        {/snippet}
      </MenuFlyoutItem>
    {/if}
    <MenuFlyoutSeparator />
    <UpdateItems />
    <MenuFlyoutItem onclick={() => sendAction({ kind: PillActionKind.OPEN_LOG_FOLDER })} text="Open log folder">
      {#snippet icon()}
        <MenuIcon glyph={Glyph.LAUNCH} />
      {/snippet}
    </MenuFlyoutItem>
    <MenuFlyoutItem onclick={() => sendAction({ kind: PillActionKind.QUIT })} text="Quit Gemini Live">
      {#snippet icon()}
        <MenuIcon glyph={Glyph.POWER} />
      {/snippet}
    </MenuFlyoutItem>
  </MenuFlyout>
{/key}
