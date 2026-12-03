<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph, GlyphPath } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import { Button, PathIcon, StackPanel, TextBlock } from "winui-svelte/components";
  import { draggable, EffectAllowed, nativeFileAt } from "winui-svelte/data-transfer";

  // One sentence each way: dragging the folder, or, while a screen reader runs, "Load unpacked" with the
  // path pasted into its folder picker, which needs no dragging
  const DRAG_STEP = "In the page that opened, turn on Developer mode, then drag this folder onto it.";
  const PASTE_STEP =
    "In the page that opened, turn on Developer mode, choose Load unpacked, and paste the folder path.";

  const WHY_EXTENSION =
    "Gemini Live uses the Google account you're signed in to in your browser, through a small companion extension that comes with the app.";
  const NO_BROWSER =
    "The extension needs a Chromium browser (Chrome, Edge, Brave, Opera or Vivaldi), and none is installed. Install one, or use an API key.";

  let isPathCopied = $state(false);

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

<StackPanel class="extension">
  {#if view.extensionSetup}
    {@const { folder, isPathFirst } = view.extensionSetup}
    <TextBlock class="live-label title" automationHeadingLevel="Level2" text="Add the extension" />
    <TextBlock class="live-supporting-text" text={isPathFirst ? PASTE_STEP : DRAG_STEP} textWrapping="Wrap" />
    {#if !isPathFirst}
      {@render folderTile(folder)}
    {/if}
    <stack-panel class="actions">
      <ChipButton
        glyph={isPathCopied ? Glyph.CHECK : Glyph.COPY}
        helpText="Puts the extension folder's path on the clipboard, to paste into the Load unpacked folder picker"
        label={isPathCopied ? "Folder path copied" : "Copy folder path"}
        onclick={() => copyPath(folder)}
      />
      <ChipButton
        glyph={Glyph.LAUNCH}
        helpText="Opens the browser's extensions page again"
        label="Open the extensions page"
        onclick={openExtensionsPage}
      />
      <ChipButton
        glyph={Glyph.CLOSE}
        helpText="Hides these steps"
        label="Close"
        onclick={() => sendAction({ kind: PillActionKind.CLOSE_EXTENSION_STEPS })}
      />
    </stack-panel>
    {#if isPathFirst}
      {@render folderTile(folder)}
    {/if}
  {:else}
    <!-- The extension is missing: why it's needed, and the button that starts it. With no Chromium
         browser it can't be added, so the button is off and says why until one is installed. -->
    <TextBlock class="live-supporting-text" text={view.isChromiumMissing ? NO_BROWSER : WHY_EXTENSION} textWrapping="Wrap" />
    <Button
      class="live-accent-button"
      automationHelpText={view.isChromiumMissing ? NO_BROWSER : "Opens the browser's extensions page and shows how to add it"}
      automationName="Add the browser extension"
      horizontalAlignment="Left"
      isEnabled={!view.isChromiumMissing}
      onclick={openExtensionsPage}
    >
      <stack-panel class="button-face">
        <PathIcon class="button-icon" automationAccessibilityView="Raw" data={GlyphPath.EXTENSION} verticalAlignment="Center" />
        <TextBlock class="live-accent-button-label" verticalAlignment="Center">Add the browser extension</TextBlock>
      </stack-panel>
    </Button>
    <ChipButton
      glyph={Glyph.KEY}
      helpText="Talks to Gemini with your own Gemini API key, without the browser extension"
      label="Use an API key instead"
      onclick={() => sendAction({ kind: PillActionKind.SET_ENGINE, engine: EngineKind.API_KEY })}
    />
  {/if}
</StackPanel>

<style>
  .extension {
    gap: 12px;
    margin-top: 4px;
  }

  .title {
    font-weight: 500;
  }

  /* M3 button with a leading icon, 8 px from its label */
  .button-face {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }

  .button-icon {
    width: 20px;
    height: 20px;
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

  .actions {
    display: flex;
    flex-direction: row;
    gap: 8px;
  }
</style>
