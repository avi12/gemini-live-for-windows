<script lang="ts" module>
  import { registerControls } from "winui-svelte";
  import * as border from "winui-svelte/bindings/microsoft/ui/xaml/controls/Border";
  import * as grid from "winui-svelte/bindings/microsoft/ui/xaml/controls/Grid";
  import * as stackPanel from "winui-svelte/bindings/microsoft/ui/xaml/controls/StackPanel";

  // The plain controls the pill's markup names (<grid>, <border>, <stack-panel>), registered where
  // they are used: each evaluation of this module registers them again, so a dev swap that made
  // winui-svelte's control list anew is mended by the next save of this file
  registerControls({
    ...border,
    ...grid,
    ...stackPanel
  });
</script>

<script lang="ts">
  import { arePreviewsOpen } from "@/lib/display/display-previews.svelte.ts";
  import { setPillWindow } from "@/lib/pill-window.ts";
  import { sendAction, view } from "@/lib/view.svelte.ts";
  import { holdVoiceLevel } from "@/lib/voice-level.svelte.ts";
  import CaptionCard from "@/ui/caption/CaptionCard.svelte";
  import { collapse } from "@/ui/fold/collapse.svelte.ts";
  import { foldWithPill } from "@/ui/motion/card-fold.ts";
  import { pillShowMotion } from "@/ui/motion/pill-show.ts";
  import Glow from "@/ui/pill/Glow.svelte";
  import Pill from "@/ui/pill/Pill.svelte";
  import { heldWindowRegions } from "@/ui/window/held-regions.svelte.ts";
  import { measureParts, PillPart, trackPart } from "@/ui/window/places.svelte.ts";
  import { themeRebuilds } from "@/ui/window/theme-rebuild.svelte.ts";
  import { shownRegionOf } from "@/ui/window/window-clip.svelte.ts";
  import { dockPillWindow, followDisplayChanges, RISE_ROOM } from "@/ui/window/window-dock.ts";
  import { PillActionKind } from "@gemini-live/protocol/view";
  import { elementSize } from "winui-svelte";
  import { Window } from "winui-svelte/components";
  import type { WindowHandle } from "winui-svelte/components";
  import { enableElementAnimation } from "winui-svelte/element-animation";
  import { exitApplication, systemSettings } from "winui-svelte/window";

  // The glow's room under the pill; the rise room (RISE_ROOM) reaches below it
  const GLOW_BELOW = 8;
  // Above the tallest the pill and its card get (the card's panels cap near 250): winui-svelte holds the
  // window at this height from the start, so a card appearing or growing never resizes it (a resize
  // shows the old picture at the new place for a frame); what the card leaves empty is clipped away
  const MAX_WINDOW_HEIGHT = 720;

  enableElementAnimation();
  holdVoiceLevel();

  const settings = systemSettings();
  const content = elementSize();
  const windowRef: { handle: WindowHandle | undefined } = $state({ handle: undefined });
  let isExitDone = $state(true);
  let isDocked = $state(false);

  const theme = themeRebuilds(() => settings.isDarkTheme);

  // Cut to what it shows only once the entrance is over (see shownRegionOf)
  let isEntered = $state(false);

  const isWindowHidden = $derived(!isDocked && isExitDone);

  // The pill is built once, with the window, and each show and hide plays on it
  const showMotion = pillShowMotion({
    onEntered() {
      // The rise ran no layout pass, so the places are still where it started
      measureParts();
      isEntered = true;
    },
    onExitStarted() {
      isEntered = false;
    },
    onExited() {
      isExitDone = true;
    }
  });

  $effect(() => {
    showMotion.show(view.isShown && isDocked);
  });
  const isBeingCaptured = $derived(arePreviewsOpen());

  const regions = heldWindowRegions();

  const displayLayout = $derived(JSON.stringify(view.displays));

  // The window is shown, and the pill's entrance starts, only once it sits on its display: showing it
  // first and docking after made it jump while it rose
  $effect(() => {
    void displayLayout;
    void view.pillDisplay;

    if (!view.isShown) {
      isDocked = false;
      return;
    }

    isDocked = dock();

    if (isDocked) {
      isExitDone = false;
    }
  });

  function dock() {
    return dockPillWindow(windowRef.handle);
  }

  // A display changed (a new resolution, the taskbar moved): back to the corner at once while shown
  $effect(() =>
    followDisplayChanges(() => {
      if (view.isShown) {
        dock();
      }
    }));

  // A new scale (scaling changed, or the window reached a display with another): back to its corner
  function rescale() {
    dock();
  }

  function dropFocusable(isActive: boolean) {
    const isKeepingFocus = isActive || view.isKeyPromptShown || !view.isFocusable;
    if (isKeepingFocus) {
      return;
    }

    sendAction({
      kind: PillActionKind.SET_FOCUSABLE,
      isFocusable: false
    });
  }
</script>

<Window
  activate={false}
  anchor="bottomRight"
  backdrop="transparent"
  dragRegions={regions.dragRegions}
  isActivatable={view.isFocusable}
  isAlwaysOnTop
  isBorderless
  isExcludedFromCapture={isBeingCaptured}
  isHidden={isWindowHidden}
  isResizable={false}
  isToolWindow
  maxHeight={MAX_WINDOW_HEIGHT}
  onactivechanged={dropFocusable}
  onclosed={exitApplication}
  onscalechanged={rescale}
  passthroughRegions={regions.passthroughRegions}
  shownRegion={shownRegionOf(isEntered)}
  sizeToContent="both"
  theme={settings.isDarkTheme ? "dark" : "light"}
  title="Gemini Live"
  bind:handle={() => windowRef.handle, handle => {
    windowRef.handle = handle;
    setPillWindow(handle);
  }}
>
  <grid
    style:padding-bottom="{GLOW_BELOW + RISE_ROOM}px"
    class="root"
    {@attach content.attach}
    {@attach trackPart(PillPart.ROOT)}
  >
    {#key theme.epoch}
      <!-- Built once and kept while hidden: building it on each show took longer than the rise, and
           the window showed nothing until the pill appeared already at rest -->
      <stack-panel class="dock" {@attach showMotion.attach}>
        <!-- Kept in the layout while folded, only unseen (foldWithPill owns its opacity); the clip
             around the orb leaves it out entirely once the orb settles -->
        <!-- The window takes the card's own height (sizeToContent), so it grows and shrinks with the card -->
        <grid>
          <border class="card" {@attach foldWithPill()} isHitTestVisible={!collapse.isCollapsed}>
            <CaptionCard />
          </border>
        </grid>
        <Glow>
          <Pill />
        </Glow>
      </stack-panel>
    {/key}
  </grid>
</Window>

<style>
  .root {
    padding-top: 16px;
    padding-right: 18px;
    padding-left: 18px;
  }

  /* The points the pill's rise and the card's fold scale about (pill-show.ts, card-fold.ts) */
  .dock {
    transform-origin: center bottom;
  }

  .card {
    align-self: end;
    transform-origin: right bottom;
  }
</style>
