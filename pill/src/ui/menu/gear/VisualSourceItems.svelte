<script lang="ts">
  import MenuHeader from "./MenuHeader.svelte";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { RadioMenuFlyoutItem } from "winui-svelte/components";

  const SOURCE_GROUP = "visual-source";

  // What Gemini sees: one of two, so a choice between both rather than a switch that only names one
  const SOURCES = [
    {
      isCamera: false,
      glyph: Glyph.DISPLAY,
      name: "Your screen"
    },
    {
      isCamera: true,
      glyph: Glyph.CAMERA,
      name: "Your camera"
    }
  ] as const;
</script>

<MenuHeader glyph={Glyph.SCREEN_SHARE} title="Gemini sees" />
{#each SOURCES as source (source.isCamera)}
  <RadioMenuFlyoutItem
    groupName={SOURCE_GROUP}
    isChecked={view.isCameraShared === source.isCamera}
    onclick={() => sendAction({
      kind: PillActionKind.SET_CAMERA,
      isOn: source.isCamera
    })}
    text={source.name}
  >
    {#snippet icon()}
      <MenuIcon glyph={source.glyph} />
    {/snippet}
  </RadioMenuFlyoutItem>
{/each}
