<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { elementRef, focusElement } from "winui-svelte";
  import { projectAs } from "winui-svelte/bindings/lifetime";
  import { KeyRoutedEventArgs } from "winui-svelte/bindings/microsoft/ui/xaml/input/KeyRoutedEventArgs";
  import { Hyperlink, PasswordBox, StackPanel, TextBlock } from "winui-svelte/components";
  import type { TextBlock as TextBlockControl } from "winui-svelte/bindings/microsoft/ui/xaml/controls/TextBlock";
  import { VirtualKey } from "winui-svelte/enums";

  type FocusableControl = Parameters<typeof focusElement>[0]["control"];

  const FOCUS_TRIES = 20;
  const FOCUS_RETRY_MILLISECONDS = 50;
  const API_KEY_PAGE = "https://aistudio.google.com/apikey";

  const box = elementRef<FocusableControl>();
  const prompt = elementRef<TextBlockControl>();
  let key = $state("");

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

  function onKeyDown(args: object) {
    const event = projectAs(args, KeyRoutedEventArgs);
    const isEscape = event.key === VirtualKey.Escape;
    if (isEscape) {
      event.handled = true;
      key = "";
      sendAction({ kind: PillActionKind.CANCEL_KEY });
      return;
    }

    const isSubmit = event.key === VirtualKey.Enter && key.trim().length > 0;
    if (!isSubmit) {
      return;
    }

    event.handled = true;
    sendAction({
      kind: PillActionKind.SUBMIT_KEY,
      key: key.trim()
    });
    key = "";
  }
</script>

<StackPanel class="key-panel">
  <TextBlock class="live-supporting-text" {@attach prompt.attach} textWrapping="Wrap">
    Paste a Gemini API key (free at
    <Hyperlink
      onclick={() => sendAction({
        kind: PillActionKind.OPEN_LINK,
        uri: API_KEY_PAGE
      })}>aistudio.google.com/apikey</Hyperlink>), then press Enter. Esc goes back.
  </TextBlock>
  <PasswordBox
    {@attach box.attach}
    automationId="api-key-box"
    automationLabeledBy={prompt.current}
    onkeydown={(_sender, args) => onKeyDown(args)}
    bind:password={key}
  />
</StackPanel>

<style>
  .key-panel {
    gap: 8px;
    margin-top: 4px;
  }
</style>
