<script lang="ts">
  import type { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import type { PillNamed } from "@gemini-live/protocol/view";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyoutSubItem, RadioMenuFlyoutItem } from "winui-svelte/components";

  interface Props {
    title: string;
    glyph?: Glyph | undefined;
    // Drawn in place of the glyph
    path?: (typeof GlyphPath)[keyof typeof GlyphPath] | undefined;
    devices: readonly PillNamed[];
    // Null is Windows' default
    chosenId: string | null;
    onchoose: (id: string | null) => void;
  }

  const props: Props = $props();

  const WINDOWS_DEFAULT_NAME = "Default (Windows)";

  const choices = $derived([
    {
      id: null,
      name: WINDOWS_DEFAULT_NAME
    },
    ...props.devices
  ]);
  // A choice that is unplugged is not listed, and Windows' default stands in for it
  const checkedId = $derived(props.devices.find(({ id }) => id === props.chosenId)?.id ?? null);
</script>

<!-- Behind one row: a PC can have a dozen of these, and they are seldom changed -->
<MenuFlyoutSubItem text={props.title}>
  {#snippet icon()}
    <MenuIcon glyph={props.glyph} path={props.path} />
  {/snippet}
  {#each choices as choice (choice.id)}
    <RadioMenuFlyoutItem
      groupName={props.title}
      isChecked={checkedId === choice.id}
      onclick={() => props.onchoose(choice.id)}
      text={choice.name}
    />
  {/each}
</MenuFlyoutSubItem>
