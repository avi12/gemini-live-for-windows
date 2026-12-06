<script lang="ts">
  import type { Snippet } from "svelte";
  import { StackPanel, TextBlock } from "winui-svelte/components";

  interface Props {
    // What to do in this step, as one short paragraph (a snippet, for the key page's link)
    description: Snippet;
    // The step's own control: a key box, a folder to drag
    children?: Snippet;
    // Chips for what only this step can do
    actions?: Snippet;
  }

  const props: Props = $props();
</script>

<!-- The one layout of the steps that open beneath a way to connect: what to do, its control, then its
     chips. Pressing the way's row again closes them. -->
<StackPanel class="step">
  <TextBlock class="live-supporting-text" textWrapping="Wrap">
    {@render props.description()}
  </TextBlock>
  {@render props.children?.()}
  {#if props.actions}
    <stack-panel class="actions">
      {@render props.actions()}
    </stack-panel>
  {/if}
</StackPanel>

<style>
  .step {
    gap: 12px;

    /* Lined up with its row's icon, so the steps read as the row's own */
    margin-block: 2px 6px;
    margin-inline: 11px 4px;
  }

  .actions {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }
</style>
