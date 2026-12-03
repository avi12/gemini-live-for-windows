<script lang="ts">
  import MenuHeader from "./MenuHeader.svelte";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { RadioMenuFlyoutItem } from "winui-svelte/components";

  const MICROPHONE_GROUP = "microphone";
  const DEFAULT_MICROPHONE_NAME = "Default (Windows)";
  const HEADSET_NAME = /headset|headphone|earbud|airpods/iu;

  const choices = $derived([
    {
      id: null,
      name: DEFAULT_MICROPHONE_NAME
    },
    ...view.microphones
  ]);

  // A headset by its own icon, every other microphone (a webcam's too) by the microphone: the camera
  // and screen icons belong to what Gemini sees, below
  function glyphOf(name: string) {
    return HEADSET_NAME.test(name) ? Glyph.HEADSET : Glyph.MICROPHONE;
  }
</script>

<MenuHeader glyph={Glyph.MICROPHONE} title="Microphone" />
{#each choices as choice (choice.id)}
  <RadioMenuFlyoutItem
    groupName={MICROPHONE_GROUP}
    isChecked={view.microphoneId === choice.id}
    onclick={() => sendAction({
      kind: PillActionKind.SET_MICROPHONE,
      microphoneId: choice.id
    })}
    text={choice.name}
  >
    {#snippet icon()}
      <MenuIcon glyph={glyphOf(choice.name)} />
    {/snippet}
  </RadioMenuFlyoutItem>
{/each}
