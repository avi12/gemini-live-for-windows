<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import StepPanel from "@/ui/caption/panels/StepPanel.svelte";
  import TermsNotice from "@/ui/caption/panels/TermsNotice.svelte";
</script>

{#snippet description()}
  Finish signing in in the window that opened. This closes by itself when you are done.
{/snippet}

{#snippet actions()}
  <ChipButton
    glyph={Glyph.LAUNCH}
    helpText="Brings the sign-in window to the front"
    label="Show the window"
    onclick={() => sendAction({ kind: PillActionKind.SIGN_IN_GOOGLE })}
  />
{/snippet}

<!-- The step of "Sign in with Google": the window opened beside the pill is where it happens -->
<StepPanel {actions} {description}>
  <TermsNotice />
</StepPanel>
