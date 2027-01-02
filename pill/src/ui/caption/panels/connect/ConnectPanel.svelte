<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { ConnectionMethod, EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import ChoiceButton from "@/ui/caption/panels/connect/ChoiceButton.svelte";
  import KeyPanel from "@/ui/caption/panels/connect/KeyPanel.svelte";
  import SignInPanel from "@/ui/caption/panels/connect/SignInPanel.svelte";
  import Collapse from "@/ui/caption/panels/connect/Collapse.svelte";
  import { PathIcon, StackPanel, TextBlock } from "winui-svelte/components";

  // The ways to connect, each with the one thing it is for, and the same look. The gear menu's "Account"
  // opens the card. No account leads: Live works with nothing set up. The account's row is about who is
  // signed in, and the only place to manage it; its voices are the voice card's to offer, so it doesn't
  const signedInAs = $derived(view.isSignedIn ? view.googleAccount : null);
  const options = $derived([
    {
      glyph: Glyph.ACCOUNT,
      method: ConnectionMethod.NONE,
      name: "No account",
      detail: "Talk, share your screen and choose a voice. No Google apps.",
      helpText: "Uses Gemini Live with no sign-in",
      action: {
        kind: PillActionKind.SET_ENGINE,
        engine: EngineKind.ANONYMOUS
      },
      panel: null,
      isOpen: () => false,
      close: {
        kind: PillActionKind.CLOSE_CONNECTION
      }
    },
    {
      glyph: Glyph.ACCOUNT,
      method: ConnectionMethod.SIGN_IN,
      name: view.isSignedIn ? "Google account" : "Sign in with Google",
      detail: signedInAs ? `Signed in: ${signedInAs.name}` : "Use Google apps and your Gemini subscription.",
      helpText: view.isSignedIn
        ? "Shows the Google account, to use, switch or disconnect it"
        : "Shows how to sign in with your Google account",
      action: {
        kind: PillActionKind.OPEN_SIGN_IN_STEPS
      },
      panel: SignInPanel,
      isOpen: () => view.isSigningIn,
      close: {
        kind: PillActionKind.CANCEL_SIGN_IN
      }
    },
    {
      glyph: Glyph.KEY,
      method: ConnectionMethod.API_KEY,
      name: "Use an API key",
      detail: "No Google account. You pay per use.",
      helpText: "Talks to Gemini with your own Gemini API key, without your Google account",
      action: {
        kind: PillActionKind.SET_ENGINE,
        engine: EngineKind.API_KEY
      },
      panel: KeyPanel,
      isOpen: () => view.isKeyPromptShown,
      close: {
        kind: PillActionKind.CANCEL_KEY
      }
    }
  ] as const);

  // Choosing the key engine asks for the key by itself; when it is already chosen, nothing would
  // change, so the same button asks for a new key
  // Pressing a way that is open closes its steps again
  function choose(option: (typeof options)[number]) {
    if (option.isOpen()) {
      sendAction(option.close);
      return;
    }

    const { action } = option;
    const isKeyEngineAlready = action.kind === PillActionKind.SET_ENGINE && view.engine === EngineKind.API_KEY;
    sendAction(isKeyEngineAlready ? { kind: PillActionKind.ASK_FOR_KEY } : action);
  }
</script>

{#snippet backIcon()}
  <PathIcon class="live-chip-path-icon" automationAccessibilityView="Raw" data={GlyphPath.ARROW_BACK} />
{/snippet}

<StackPanel class="connect">
  <!-- A card opened by the person can be left; one a missing session opened has nothing to go back to -->
  <grid class="head">
    <TextBlock class="live-label title" automationHeadingLevel="Level2">Gemini Live</TextBlock>
    {#if view.canLeaveConnection}
      <StackPanel gridColumn={1}>
        <ChipButton
          glyph={Glyph.CLOSE}
          helpText="Closes this without changing how Gemini Live connects"
          icon={backIcon}
          label="Back"
          onclick={() => sendAction({ kind: PillActionKind.CLOSE_CONNECTION })}
        />
      </StackPanel>
    {/if}
  </grid>
  {#each options as option (option.method)}
    {@const isOpen = option.isOpen()}
    {@const Steps = option.panel}
    <stack-panel class="way">
      <ChoiceButton
        name={option.name}
        detail={option.detail}
        glyph={option.glyph}
        helpText={option.helpText}
        isActive={view.activeMethod === option.method}
        {isOpen}
        onclick={() => choose(option)}
      />
      <!-- Its steps open right under it, and the ways below slide down with them -->
      {#if Steps}
        <Collapse {isOpen}>
          <Steps />
        </Collapse>
      {/if}
    </stack-panel>
  {/each}
</StackPanel>

<style>
  .connect {
    gap: 8px;
    margin-top: 4px;
  }

  /* A way and its steps, with no gap between: the steps' room is only there while they are open */
  .way {
    display: flex;
    flex-direction: column;
  }

  /* The title takes what is left of the row, Back sits at its end */
  .head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    align-items: center;
  }

  .title {
    margin-bottom: 4px;
    font-weight: 500;
  }

  .live-chip-path-icon {
    align-self: center;
  }

  .live-label {
    align-self: center;
  }
</style>
