<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Hyperlink, TextBlock } from "winui-svelte/components";

  const TERMS_PAGE = "https://policies.google.com/terms";
</script>

<!-- Shown under every way that uses a Google account, which Google's terms may not allow for this -->
<TextBlock class="live-supporting-text" textWrapping="Wrap">
  This may go against Google's Terms of Service.
  <Hyperlink
    onclick={() => sendAction({
      kind: PillActionKind.OPEN_LINK,
      uri: TERMS_PAGE
    })}>Read the terms</Hyperlink>
</TextBlock>
