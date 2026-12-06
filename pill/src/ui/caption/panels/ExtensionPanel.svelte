<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { PENDING_EXTENSION_FOLDER, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import StepPanel from "@/ui/caption/panels/StepPanel.svelte";
  import { PathIcon, TextBlock } from "winui-svelte/components";
  import { draggable, EffectAllowed, nativeFileAt } from "winui-svelte/data-transfer";

  // One sentence each way: dragging the folder, or, while a screen reader runs, "Load unpacked" with the
  // path pasted into its folder picker, which needs no dragging
  const DRAG_STEP = "On your browser's extensions page, turn on Developer mode, then drag this folder onto it.";
  const PASTE_STEP =
    "On your browser's extensions page, turn on Developer mode, choose Load unpacked, and paste the folder path.";

  let isPathCopied = $state(false);

  // What the steps show stays as it was while they close: the view empties the moment they are asked to
  // close, and steps that went blank at once would leave an empty gap for the closing room to shrink
  let setup = $state(view.extensionSetup);

  $effect(() => {
    if (view.extensionSetup !== null) {
      setup = view.extensionSetup;
    }
  });

  function openExtensionsPage() {
    sendAction({ kind: PillActionKind.CONNECT_EXTENSION });
  }

  function copyPath(folder: string) {
    sendAction({
      kind: PillActionKind.COPY_TEXT,
      text: folder
    });
    isPathCopied = true;
  }
</script>

<!-- Dragged out like a file from Explorer: the browser receives the extension's folder itself -->
{#snippet folderTile(folder: string)}
  <stack-panel class="extension-folder">
    <border
      class="folder-handle live-drag-tile-icon-box"
      {@attach draggable({
        files: [nativeFileAt(folder)],
        effectAllowed: EffectAllowed.copy
      })}
      automationHelpText="Drag onto the browser's extensions page"
      automationName="Gemini Live extension folder"
    >
      <PathIcon
        class="live-drag-tile-icon"
        automationAccessibilityView="Raw"
        data={GlyphPath.FOLDER}
        horizontalAlignment="Center"
        verticalAlignment="Center"
      />
    </border>
    <TextBlock
      class="live-supporting-text live-drag-tile-label"
      automationAccessibilityView="Raw"
      text="Gemini Live extension"
      verticalAlignment="Center"
    />
  </stack-panel>
{/snippet}

<!-- The step shows at once; the folder, its tile and its copy button join when it is ready. A screen
     reader needs no tile to drag: it pastes the path instead. -->
{#if setup}
  {@const { folder, isPathFirst } = setup}
  {@const isFolderReady = folder !== PENDING_EXTENSION_FOLDER}
  {#snippet description()}
    {#if isPathFirst}
      {PASTE_STEP}
    {:else}
      {DRAG_STEP}
    {/if}
  {/snippet}
  {#snippet actions()}
    {#if isFolderReady}
      <ChipButton
        glyph={isPathCopied ? Glyph.CHECK : Glyph.COPY}
        helpText="Puts the extension folder's path on the clipboard, to paste into the Load unpacked folder picker"
        label={isPathCopied ? "Folder path copied" : "Copy folder path"}
        onclick={() => copyPath(folder)}
      />
    {/if}
    <ChipButton
      glyph={Glyph.LAUNCH}
      helpText="Opens the browser's extensions page again"
      label="Open the extensions page"
      onclick={openExtensionsPage}
    />
  {/snippet}
  <StepPanel {actions} {description}>
    {#if isFolderReady && !isPathFirst}
      {@render folderTile(folder)}
    {/if}
  </StepPanel>
{/if}

<style>
  .extension-folder {
    display: flex;
    flex-direction: row;
    gap: 12px;
    align-self: flex-start;
  }

  /* Only the folder icon is dragged, like a file icon in Explorer */
  .folder-handle {
    cursor: copy;
  }
</style>
