<script lang="ts">
  import { menuOf } from "./menu.svelte.ts";
  import { describeDisplay } from "@/lib/display/display-labels.ts";
  import { arePreviewsOpen, previewOf, setPreviewsOpen, syncPreviews } from "@/lib/display/display-previews.svelte.ts";
  import { pillPreview, sendAction, view } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import type { PillView } from "@gemini-live/protocol/view";
  import { Button, Flyout, Image, TextBlock } from "winui-svelte/components";

  const menu = menuOf();

  // The menu is open exactly while the previews are. Taken away while it is open (a display was unplugged,
  // and one is nothing to pick from), it never tells that it closed
  $effect(() => () => setPreviewsOpen(false));

  $effect(() => {
    syncPreviews({
      displays: view.displays,
      framesPerSecond: pillPreview.framesPerSecond
    });
  });

  function share(displayId: string) {
    sendAction({
      kind: PillActionKind.SHARE,
      displayId
    });
  }
</script>

{#snippet tile(display: PillView["displays"][number])}
  {@const picture = previewOf(display.id)}
  <stack-panel class="tile">
    <border class="frame live-display-frame">
      {#if picture}
        <Image class="image" source={picture} />
      {/if}
    </border>
    <TextBlock class="tile-name">{describeDisplay(display)}</TextBlock>
  </stack-panel>
{/snippet}

{#key menu.generation}
  <Flyout
    {@attach menu.attach}
    onclosed={menu.props.onclosed}
    onclosing={menu.props.onclosing}
    placement={menu.props.placement}
    shouldConstrainToRootBounds={menu.props.shouldConstrainToRootBounds}
    bind:open={arePreviewsOpen, setPreviewsOpen}
  >
    <stack-panel class="picker">
      {#each view.displays as display (display.id)}
        {#if view.sharedDisplay === display.id}
          <Button class="option live-display-shared" onclick={() => share(display.id)}>
            {@render tile(display)}
          </Button>
        {:else}
          <Button class="option" onclick={() => share(display.id)}>
            {@render tile(display)}
          </Button>
        {/if}
      {/each}
    </stack-panel>
  </Flyout>
{/key}

<style>
  .picker {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }

  .tile {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .frame {
    width: 112px;
    height: 63px;
  }

  .tile-name {
    max-width: 112px;
    font-size: 12px;
    text-wrap: wrap;
  }

  .option {
    padding: 6px;
  }

  .image {
    object-fit: contain;
  }
</style>
