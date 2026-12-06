<script lang="ts">
  import type { Snippet } from "svelte";
  import { Tween } from "svelte/motion";
  import { Motion } from "@/ui/motion/motion.ts";
  import { emphasized } from "@/ui/motion/easing.ts";
  import { elementSize } from "winui-svelte";
  import { ScrollViewer } from "winui-svelte/components";

  interface Props {
    isOpen: boolean;
    children: Snippet;
  }

  const props: Props = $props();

  // Below this the room counts as closed, and what it held is taken out
  const CLOSED_HEIGHT = 0.5;

  const content = elementSize();
  const room = new Tween(0, {
    duration: Motion.STEPS_MILLISECONDS,
    easing: emphasized
  });

  // The room opens to what its content asks for, and follows it while it changes
  $effect(() => {
    room.target = props.isOpen ? content.desiredHeight : 0;
  });

  // Kept in place while the room closes around it, so it is covered over by the edge, never faded
  const isShown = $derived(props.isOpen || room.current > CLOSED_HEIGHT);
</script>

<!-- Material 3's expand and collapse: the room grows and shrinks on the emphasized curve while the
     content stays put and is uncovered (or covered) by its edge. A scroll viewer holds it (scrolling
     off): it clips what is outside the room and offers the content all the height it wants, so the
     height to open to can still be read while the room is shut. -->
{#if isShown}
  <ScrollViewer
    height={room.current}
    horizontalScrollBarVisibility="Disabled"
    verticalScrollBarVisibility="Hidden"
    verticalScrollMode="Disabled"
  >
    <stack-panel {@attach content.attach}>
      {@render props.children()}
    </stack-panel>
  </ScrollViewer>
{/if}
