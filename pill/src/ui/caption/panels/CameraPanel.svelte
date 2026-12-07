<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { CameraProblem, PillActionKind } from "@gemini-live/protocol/view";
  import type { PillCameraProblem } from "@gemini-live/protocol/view";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import { StackPanel, TextBlock } from "winui-svelte/components";

  interface Props {
    // The transcript sits above, so a rule sets the note apart from it
    isBelowConversation: boolean;
  }

  const props: Props = $props();

  interface CameraNote {
    title: string;
    detail: string;
    isFixedInSettings: boolean;
  }

  const STILL_SCREEN = "Gemini still sees your screen.";

  // Why the camera did not switch on, in words, and whether Settings is where it is fixed
  const NOTES = {
    [CameraProblem.ACCESS_DENIED]: () => ({
      title: "Camera access is off for Gemini Live",
      detail: `${STILL_SCREEN} Turn on camera access for Gemini Live in Settings, then try again.`,
      isFixedInSettings: true
    }),
    [CameraProblem.IN_USE]: (appName: string | null) => ({
      title: appName === null ? "Another app is using the camera" : `${appName} is using the camera`,
      detail: `${STILL_SCREEN} Try again once it lets go of the camera, or close it.`,
      isFixedInSettings: false
    }),
    [CameraProblem.UNAVAILABLE]: () => ({
      title: "Gemini Live couldn't open the camera",
      detail: `${STILL_SCREEN} Try again in a moment.`,
      isFixedInSettings: false
    })
  } as const satisfies Record<CameraProblem, (appName: string | null) => CameraNote>;

  function noteOf({ kind, appName }: PillCameraProblem) {
    return NOTES[kind](appName);
  }

  function retry() {
    sendAction({
      kind: PillActionKind.SET_CAMERA,
      isOn: true
    });
  }
</script>

{#if view.cameraProblem}
  {@const note = noteOf(view.cameraProblem)}
  <!-- Announced when it appears: the menu that was clicked has closed, so this is the only answer -->
  <StackPanel class="camera-problem" automationLiveSetting="Assertive">
    {#if props.isBelowConversation}
      <border class="live-divider" automationAccessibilityView="Raw"></border>
    {/if}
    <TextBlock class="live-label title" automationHeadingLevel="Level2" textWrapping="Wrap">{note.title}</TextBlock>
    <TextBlock class="live-supporting-text" textWrapping="Wrap">{note.detail}</TextBlock>
    <stack-panel class="actions">
      {#if note.isFixedInSettings}
        <ChipButton
          glyph={Glyph.LAUNCH}
          helpText="Opens Windows' camera privacy settings"
          label="Open camera settings"
          onclick={() => sendAction({ kind: PillActionKind.OPEN_CAMERA_SETTINGS })}
        />
      {/if}
      <ChipButton glyph={Glyph.CAMERA} helpText="Tries to switch to your camera again" label="Try again" onclick={retry} />
      <ChipButton
        glyph={Glyph.CLOSE}
        helpText="Hides this note"
        label="Close"
        onclick={() => sendAction({ kind: PillActionKind.CLOSE_CAMERA_PROBLEM })}
      />
    </stack-panel>
  </StackPanel>
{/if}

<style>
  .camera-problem {
    gap: 8px;
    margin-top: 4px;
  }

  .title {
    font-weight: 500;
  }

  .actions {
    display: flex;
    flex-direction: row;
    gap: 8px;
    margin-top: 4px;
  }
</style>
