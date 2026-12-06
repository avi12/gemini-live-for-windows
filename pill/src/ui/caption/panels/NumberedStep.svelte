<script lang="ts">
  import type { Snippet } from "svelte";
  import { TextBlock } from "winui-svelte/components";

  interface Props {
    // Its place in the steps, from 1
    position: number;
    // What to do, as one short sentence
    text: string;
    // What helps do it: a button, a folder to drag
    children?: Snippet;
  }

  const props: Props = $props();
</script>

<!-- One step of a procedure: its number beside what to do, and the control that does it right under,
     lined up with the words -->
<stack-panel class="numbered-step">
  <stack-panel class="step-head">
    <border class="live-step-number" automationAccessibilityView="Raw" verticalAlignment="Center">
      <TextBlock
        class="live-step-number-text"
        horizontalAlignment="Center"
        text={String(props.position)}
        verticalAlignment="Center"
      />
    </border>
    <TextBlock
      class="live-step-text"
      text={props.text}
      textWrapping="Wrap"
      verticalAlignment="Center"
    />
  </stack-panel>
  {#if props.children}
    <stack-panel class="step-control">
      {@render props.children()}
    </stack-panel>
  {/if}
</stack-panel>

<style>
  .numbered-step {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .step-head {
    display: flex;
    flex-direction: row;
    gap: 12px;
  }

  /* Under the words, not under the number: 24 px of number and 12 px between */
  .step-control {
    margin-inline-start: 36px;
  }
</style>
