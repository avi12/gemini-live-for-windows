<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { PENDING_EXTENSION_FOLDER, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import { CONTINUE_LABEL } from "@/ui/caption/panels/connect/steps/labels.ts";
  import NumberedStep from "@/ui/caption/panels/connect/steps/NumberedStep.svelte";
  import TermsNotice from "@/ui/caption/panels/connect/steps/TermsNotice.svelte";
  import { PathIcon, TextBlock } from "winui-svelte/components";
  import { draggable, EffectAllowed, nativeFileAt } from "winui-svelte/data-transfer";

  const OPEN_STEP = "Open your browser's extensions page.";
  const DEVELOPER_MODE_STEP = "Turn on Developer mode on that page.";
  const DRAG_STEP = "Drag this folder onto the page.";
  // While a screen reader runs: nothing to drag, so the path is copied first and pasted last
  const COPY_PATH_STEP = "Copy the extension folder's path.";
  const PASTE_STEP = "Turn on Developer mode, choose Load unpacked, then paste the folder path.";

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
    <TextBlock class="live-supporting-text live-drag-tile-label" automationAccessibilityView="Raw" verticalAlignment="Center">
      Gemini Live extension
    </TextBlock>
  </stack-panel>
{/snippet}

{#snippet openPageButton()}
  <ChipButton
    glyph={Glyph.LAUNCH}
    helpText="Opens the browser's extensions page"
    label="Open the extensions page"
    onclick={openExtensionsPage}
  />
{/snippet}

{#snippet copyPathButton(folder: string)}
  <ChipButton
    glyph={isPathCopied ? Glyph.CHECK : Glyph.COPY}
    helpText="Puts the extension folder's path on the clipboard, to paste into the Load unpacked folder picker"
    label={isPathCopied ? "Folder path copied" : "Copy folder path"}
    onclick={() => copyPath(folder)}
  />
{/snippet}

<!-- Three steps in the order they are done, each with the one control it needs. Dragging the folder comes
     last, onto the page. A screen reader has no use for a tile to drag: it copies the path first, so the
     clipboard is ready, then opens the page, and turns on Developer mode and pastes the path into Load
     unpacked's folder picker at the end. -->
{#if setup}
  {@const { folder, isPathFirst } = setup}
  {@const isFolderReady = folder !== PENDING_EXTENSION_FOLDER}
  <stack-panel class="steps">
    {#if isPathFirst}
      <NumberedStep position={1} text={COPY_PATH_STEP}>
        {#if isFolderReady}
          {@render copyPathButton(folder)}
        {/if}
      </NumberedStep>
      <NumberedStep position={2} text={OPEN_STEP}>
        {@render openPageButton()}
      </NumberedStep>
      <NumberedStep position={3} text={PASTE_STEP} />
    {:else}
      <NumberedStep position={1} text={OPEN_STEP}>
        {@render openPageButton()}
      </NumberedStep>
      <NumberedStep position={2} text={DEVELOPER_MODE_STEP} />
      <NumberedStep position={3} text={DRAG_STEP}>
        {#if isFolderReady}
          {@render folderTile(folder)}
        {/if}
      </NumberedStep>
    {/if}
    <TermsNotice />
    <!-- Last, like the sign-in step's: linked already (set up before, or in another browser), the steps
         are not needed to go on -->
    {#if view.isExtensionLinked}
      <ChipButton
        glyph={Glyph.CHECK}
        helpText="Uses the browser extension's Google account with Gemini Live"
        label={CONTINUE_LABEL}
        onclick={() => sendAction({ kind: PillActionKind.CONTINUE_WITH_EXTENSION })}
      />
    {/if}
  </stack-panel>
{/if}

<style>
  .steps {
    display: flex;
    flex-direction: column;
    gap: 14px;

    /* Lined up with its row's icon, like the other ways' steps */
    margin-block: 4px 8px;
    margin-inline: 11px 4px;
  }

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
