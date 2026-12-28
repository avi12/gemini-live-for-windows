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
  <grid class="step-head">
    <border class="live-step-number" automationAccessibilityView="Raw" verticalAlignment="Center">
      <TextBlock class="live-step-number-text">
        {props.position}
      </TextBlock>
    </border>
    <TextBlock class="live-step-text" gridColumn={1}>{props.text}</TextBlock>
  </grid>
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

  /* The words take what the number leaves, so a long step wraps */
  .step-head {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    gap: 12px;
  }

  /* Under the words, not under the number: 24 px of number and 12 px between */
  .step-control {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-inline-start: 36px;
  }

  .live-step-number-text {
    align-self: center;
    justify-self: center;
  }

  .live-step-text {
    align-self: center;
    text-wrap: wrap;
  }
</style>
