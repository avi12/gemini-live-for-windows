<script lang="ts">
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { Glyph } from "@/ui/glyph/glyphs.ts";
  import ChipButton from "@/ui/caption/panels/ChipButton.svelte";
  import StepPanel from "@/ui/caption/panels/StepPanel.svelte";
  import { elementRef, focusElement } from "winui-svelte";
  import { projectAs } from "winui-svelte/bindings/lifetime";
  import { KeyRoutedEventArgs } from "winui-svelte/bindings/microsoft/ui/xaml/input/KeyRoutedEventArgs";
  import { Hyperlink, PasswordBox, StackPanel, TextBlock } from "winui-svelte/components";
  import { VirtualKey } from "winui-svelte/enums";

  type FocusableControl = Parameters<typeof focusElement>[0]["control"];

  const FOCUS_TRIES = 20;
  const FOCUS_RETRY_MILLISECONDS = 50;
  const API_KEY_PAGE = "https://aistudio.google.com/apikey";

  // The key is checked once typing pauses this long, not on every keystroke
  const TYPING_PAUSE_MILLISECONDS = 600;

  const box = elementRef<FocusableControl>();
  let key = $state("");
  // The key the app was last asked about: its answer is shown only while the box still holds it
  let checkedKey = $state("");

  const isAnswerCurrent = $derived(key.trim() === checkedKey && checkedKey !== "");
  // Done waits for a key to press it on: not an empty box, not while a check runs, not once Gemini Live
  // has refused what the box holds (invalid, out of quota, unreachable, any other error)
  const canSubmit = $derived(key.trim() !== "" && !view.isCheckingKey && !(isAnswerCurrent && view.keyError));

  $effect(() => {
    const typed = key.trim();
    const isAlreadyAsked = typed === checkedKey;
    if (isAlreadyAsked) {
      return;
    }

    const timer = setTimeout(() => {
      checkedKey = typed;
      sendAction({
        kind: PillActionKind.CHECK_KEY,
        key: typed
      });
    }, TYPING_PAUSE_MILLISECONDS);
    return () => clearTimeout(timer);
  });

  $effect(() => {
    sendAction({
      kind: PillActionKind.SET_FOCUSABLE,
      isFocusable: true
    });
  });

  $effect(() => {
    const { current } = box;
    const isBoxMissing = current === undefined;
    if (isBoxMissing) {
      return;
    }

    let triesLeft = FOCUS_TRIES;
    const timer = setInterval(() => {
      triesLeft--;
      const isFocused = focusElement({ control: current });
      const isDone = isFocused || triesLeft <= 0;
      if (isDone) {
        clearInterval(timer);
      }
    }, FOCUS_RETRY_MILLISECONDS);
    return () => clearInterval(timer);
  });

  function goBack() {
    key = "";
    sendAction({ kind: PillActionKind.CANCEL_KEY });
  }

  // Enter and the Done button both land here. The key is checked with Gemini Live and only kept once it
  // is taken, so the box keeps what was typed (to fix a typo) and nothing is sent while the box is empty
  // or a check is running.
  function submitKey() {
    if (!canSubmit) {
      return;
    }

    // Its answer is the one the box shows next, so no second check is asked for what was just typed
    checkedKey = key.trim();
    sendAction({
      kind: PillActionKind.SUBMIT_KEY,
      key: checkedKey
    });
  }

  function onKeyDown(args: object) {
    const event = projectAs(args, KeyRoutedEventArgs);
    const isEscape = event.key === VirtualKey.Escape;
    if (isEscape) {
      event.handled = true;
      goBack();
      return;
    }

    const isSubmit = event.key === VirtualKey.Enter;
    if (!isSubmit) {
      return;
    }

    event.handled = true;
    submitKey();
  }
</script>

{#snippet description()}
  Paste a Gemini API key (free at
  <Hyperlink
    onclick={() => sendAction({
      kind: PillActionKind.OPEN_LINK,
      uri: API_KEY_PAGE
    })}>aistudio.google.com/apikey</Hyperlink>), then press Enter or Done.
{/snippet}

<StepPanel {description}>
  <!-- The box takes what is left of the row, and the button that does what Enter does sits after it -->
  <grid class="key-row">
    <PasswordBox
      class="key-box"
      {@attach box.attach}
      automationId="api-key-box"
      automationName="Gemini API key"
      onkeydown={(_sender, args) => onKeyDown(args)}
      bind:password={key}
    />
    <StackPanel gridColumn={1} verticalAlignment="Center">
      <ChipButton
        glyph={Glyph.CHECK}
        helpText="Checks the Gemini API key with Gemini Live, and starts it with the key once it is accepted"
        isEnabled={canSubmit}
        label={view.isCheckingKey ? "Checking…" : "Done"}
        onclick={submitKey}
      />
    </StackPanel>
  </grid>
  <!-- Under the box, as the key is typed: what Gemini Live said about what the box holds now. Read out when
       it appears, so a key that is not taken is heard, not only seen. -->
  {#if isAnswerCurrent && view.keyError}
    <TextBlock
      class="live-error-text"
      automationLiveSetting="Assertive"
      text={view.keyError}
      textWrapping="Wrap"
    />
  {:else if isAnswerCurrent && view.isCheckingKey}
    <TextBlock class="live-supporting-text" automationLiveSetting="Polite" text="Checking the key…" />
  {:else if isAnswerCurrent && view.isKeyAccepted}
    <TextBlock class="live-supporting-text" automationLiveSetting="Polite" text="Gemini Live accepts this key." />
  {/if}
</StepPanel>

<style>
  .key-row {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    column-gap: 8px;
  }

  .key-box {
    grid-column: 1;
  }
</style>
