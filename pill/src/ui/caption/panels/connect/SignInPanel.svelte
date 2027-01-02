<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import { CONTINUE_LABEL } from "@/ui/caption/panels/connect/steps/labels.ts";
  import GoogleLogo from "@/ui/caption/panels/connect/steps/GoogleLogo.svelte";
  import StepPanel from "@/ui/caption/panels/connect/steps/StepPanel.svelte";
  import TermsNotice from "@/ui/caption/panels/connect/steps/TermsNotice.svelte";
  import { PersonPicture, TextBlock } from "winui-svelte/components";

  const PICTURE_SIZE = 40;
</script>

{#snippet description()}
  {#if view.isSignedIn}
    You are signed in with Google. Continue to use this account with Gemini.
  {:else}
    Sign in to your Google account in a window beside the pill. It closes by itself when you are done.
  {/if}
{/snippet}

{#snippet icon()}
  <GoogleLogo />
{/snippet}

{#snippet profile(account: NonNullable<typeof view.googleAccount>)}
  <!-- Who signed in: their picture (their initials while it has none) and full name -->
  <stack-panel class="profile">
    <PersonPicture
      automationAccessibilityView="Raw"
      displayName={account.name}
      height={PICTURE_SIZE}
      width={PICTURE_SIZE}
      {...account.pictureUri && { profilePicture: account.pictureUri }}
    />
    <TextBlock class="live-choice-name">{account.name}</TextBlock>
  </stack-panel>
{/snippet}

{#snippet actions()}
  {#if view.isSignedIn}
    <!-- Going on, then under it what changes the account: three chips are wider than the card -->
    <stack-panel class="signed-in">
      <stack-panel class="chips">
        <ChipButton
          glyph={Glyph.CHECK}
          helpText="Uses this Google account with Gemini Live"
          label={CONTINUE_LABEL}
          onclick={() => sendAction({ kind: PillActionKind.CONTINUE_WITH_GOOGLE })}
        />
      </stack-panel>
      <stack-panel class="chips">
        <ChipButton
          glyph={Glyph.ACCOUNT}
          helpText="Opens the Google sign-in window to pick another account"
          label="Switch account"
          onclick={() => sendAction({ kind: PillActionKind.SIGN_IN_GOOGLE })}
        />
        <ChipButton
          glyph={Glyph.CLOSE}
          helpText="Signs Gemini Live out of this Google account"
          label="Disconnect"
          onclick={() => sendAction({ kind: PillActionKind.DISCONNECT_GOOGLE })}
        />
      </stack-panel>
    </stack-panel>
  {:else}
    <ChipButton
      glyph={Glyph.LAUNCH}
      helpText="Opens the Google sign-in window, or brings it to the front"
      {icon}
      label="Continue with Google"
      onclick={() => sendAction({ kind: PillActionKind.SIGN_IN_GOOGLE })}
    />
  {/if}
{/snippet}

<!-- The step of "Sign in with Google": the window opened beside the pill is where it happens; once
     someone has signed in, the step shows who and waits for them to continue. Nobody is named otherwise -->
<StepPanel {actions} {description}>
  {#if view.isSignedIn && view.googleAccount}
    {@render profile(view.googleAccount)}
  {/if}
  {#if view.signInProblem}
    <TextBlock class="live-error-text" automationLiveSetting="Assertive">{view.signInProblem}</TextBlock>
  {/if}
  <TermsNotice />
</StepPanel>

<style>
  /* The picture and the name, 12 px apart */
  .profile {
    display: flex;
    flex-direction: row;
    gap: 12px;
  }

  .live-choice-name {
    align-self: center;
  }

  .signed-in {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .chips {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }
</style>
