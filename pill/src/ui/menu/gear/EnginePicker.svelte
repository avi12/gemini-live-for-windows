<script lang="ts">
  import MenuHeader from "./MenuHeader.svelte";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import MenuIcon from "@/ui/menu/MenuIcon.svelte";
  import { MenuFlyoutItem, RadioMenuFlyoutItem } from "winui-svelte/components";

  const ENGINE_GROUP = "engine";
  // Beside the menu rather than over the rows around the item
  const TOOL_TIP_PLACEMENT = "Left";

  const CHOICES = [
    {
      kind: EngineKind.GOOGLE,
      glyph: Glyph.ACCOUNT,
      name: "Your Gemini subscription",
      detail: "Your Gemini subscription, through Google's own web client and the browser extension. Unofficial: Google may suspend an account that uses it."
    },
    {
      kind: EngineKind.API_KEY,
      glyph: Glyph.KEY,
      name: "Your API key",
      detail: "The public Gemini Live API, billed to your key. No extension, and your Google account isn't involved."
    }
  ] as const;

  const isChangeKeyShown = $derived(view.engine === EngineKind.API_KEY);
  const isExtensionSetupShown = $derived(view.engine === EngineKind.GOOGLE);
</script>

<MenuHeader glyph={Glyph.CLOUD} title="Gemini runs on" />
{#each CHOICES as choice (choice.kind)}
  <RadioMenuFlyoutItem
    groupName={ENGINE_GROUP}
    isChecked={view.engine === choice.kind}
    onclick={() => sendAction({
      kind: PillActionKind.SET_ENGINE,
      engine: choice.kind
    })}
    text={choice.name}
    toolTip={choice.detail}
    toolTipPlacement={TOOL_TIP_PLACEMENT}
  >
    {#snippet icon()}
      <MenuIcon glyph={choice.glyph} />
    {/snippet}
  </RadioMenuFlyoutItem>
{/each}
{#if isExtensionSetupShown}
  <MenuFlyoutItem
    onclick={() => sendAction({ kind: PillActionKind.CONNECT_EXTENSION })}
    text="Set up the browser extension…"
    toolTip="Add the extension to a browser, or move it to another one; the browser it was in before turns it off."
    toolTipPlacement={TOOL_TIP_PLACEMENT}
  >
    {#snippet icon()}
      <MenuIcon glyph={Glyph.EXTENSION} />
    {/snippet}
  </MenuFlyoutItem>
{/if}
{#if isChangeKeyShown}
  <MenuFlyoutItem onclick={() => sendAction({ kind: PillActionKind.ASK_FOR_KEY })} text="Change API key…">
    {#snippet icon()}
      <MenuIcon glyph={Glyph.EDIT} />
    {/snippet}
  </MenuFlyoutItem>
{/if}
