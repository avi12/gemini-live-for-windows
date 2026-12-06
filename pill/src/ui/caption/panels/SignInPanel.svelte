<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import GoogleLogo from "@/ui/caption/panels/GoogleLogo.svelte";
  import StepPanel from "@/ui/caption/panels/StepPanel.svelte";
  import TermsNotice from "@/ui/caption/panels/TermsNotice.svelte";
</script>

{#snippet description()}
  Sign in to your Google account in a window beside the pill. It closes by itself when you are done.
{/snippet}

{#snippet icon()}
  <GoogleLogo />
{/snippet}

{#snippet actions()}
  <ChipButton
    glyph={Glyph.LAUNCH}
    helpText="Opens the Google sign-in window, or brings it to the front"
    {icon}
    label="Continue with Google"
    onclick={() => sendAction({ kind: PillActionKind.SIGN_IN_GOOGLE })}
  />
{/snippet}

<!-- The step of "Sign in with Google": the window opened beside the pill is where it happens -->
<StepPanel {actions} {description}>
  <TermsNotice />
</StepPanel>
