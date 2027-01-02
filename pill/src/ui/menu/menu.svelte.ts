import { elementRef } from "winui-svelte";
import type { CompositionVisual } from "winui-svelte/bindings/microsoft/ui/composition/Visual";
import type { Flyout } from "winui-svelte/bindings/microsoft/ui/xaml/controls/Flyout";
import type { MenuFlyout } from "winui-svelte/bindings/microsoft/ui/xaml/controls/MenuFlyout";

import { choosableItemsOf } from "./choosable-items.ts";
import { menuSurfaceOf, restoreMenuSurface, startMenuExit } from "./menu-exit.ts";
import { leaveBy, LeavingKind, STAYING } from "./menu-leaving.ts";
import type { Leaving } from "./menu-leaving.ts";

// A menu closed by choosing an item goes at once, as Windows' own menus do: fading and sinking away
// after a click made it feel as if the click had not landed. Dismissed (a click elsewhere, Escape),
// it leaves with the exit motion.
//
// A windowed flyout that is opened again takes its clicks away from where it draws (rows off by one
// or more), so each caller keys its flyout on `generation` and every opening gets a new one.
export function menuOf() {
  const flyout = elementRef<Flyout | MenuFlyout>();
  let generation = $state(0);
  let leaving: Leaving<CompositionVisual> = STAYING;
  let stopListening: (() => void)[] = [];

  function leave(way: Leaving<CompositionVisual>) {
    leaving = leaveBy({
      leaving,
      way
    });
  }

  function choose() {
    leave({ kind: LeavingKind.CHOSEN });
  }

  function forgetChoices() {
    for (const stop of stopListening) {
      stop();
    }

    stopListening = [];
  }

  function onopened() {
    forgetChoices();
    const control = flyout.current;
    const isMenu = control !== undefined && "items" in control;
    if (!isMenu) {
      return;
    }

    for (const item of choosableItemsOf(control.items)) {
      stopListening.push(item.onClick(choose));
    }
  }

  function onclosing(...[, args]: [unknown, { cancel: boolean }]) {
    const control = flyout.current;
    const isIgnored = leaving.kind !== LeavingKind.STAYING || control === undefined;
    if (isIgnored) {
      return;
    }

    const surface = menuSurfaceOf(control);
    const isSurfaceMissing = surface === null;
    if (isSurfaceMissing) {
      return;
    }

    leave({
      kind: LeavingKind.DISMISSED,
      visual: startMenuExit({
        surface,
        onDone: () => control.hide()
      })
    });
    args.cancel = true;
  }

  function onclosed() {
    const left = leaving;
    leaving = STAYING;
    forgetChoices();
    generation += 1;

    if (left.kind === LeavingKind.DISMISSED) {
      restoreMenuSurface(left.visual);
    }
  }

  return {
    get generation() {
      return generation;
    },
    props: {
      placement: "Top" as const,
      shouldConstrainToRootBounds: false,
      onopened,
      onclosing,
      onclosed
    },
    attach: flyout.attach
  };
}
