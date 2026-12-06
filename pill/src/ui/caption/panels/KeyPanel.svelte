<script lang="ts">
  import { sendAction } from "@/lib/view.svelte.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import StepPanel from "@/ui/caption/panels/StepPanel.svelte";
  import { elementRef, focusElement } from "winui-svelte";
  import { projectAs } from "winui-svelte/bindings/lifetime";
  import { KeyRoutedEventArgs } from "winui-svelte/bindings/microsoft/ui/xaml/input/KeyRoutedEventArgs";
  import { Hyperlink, PasswordBox } from "winui-svelte/components";
  import { VirtualKey } from "winui-svelte/enums";

  type FocusableControl = Parameters<typeof focusElement>[0]["control"];

  const FOCUS_TRIES = 20;
  const FOCUS_RETRY_MILLISECONDS = 50;
  const API_KEY_PAGE = "https://aistudio.google.com/apikey";

  const box = elementRef<FocusableControl>();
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

  function goBack() {
    key = "";
    sendAction({ kind: PillActionKind.CANCEL_KEY });
  }

  function onKeyDown(args: object) {
    const event = projectAs(args, KeyRoutedEventArgs);
    const isEscape = event.key === VirtualKey.Escape;
    if (isEscape) {
      event.handled = true;
      goBack();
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

{#snippet description()}
  Paste a Gemini API key (free at
  <Hyperlink
    onclick={() => sendAction({
      kind: PillActionKind.OPEN_LINK,
      uri: API_KEY_PAGE
    })}>aistudio.google.com/apikey</Hyperlink>), then press Enter.
{/snippet}

<StepPanel {description}>
  <PasswordBox
    {@attach box.attach}
    automationId="api-key-box"
    automationName="Gemini API key"
    onkeydown={(_sender, args) => onKeyDown(args)}
    bind:password={key}
  />
</StepPanel>
