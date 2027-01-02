import { registerControls } from "winui-svelte";
import { Border } from "winui-svelte/bindings/microsoft/ui/xaml/controls/Border";
import { Grid } from "winui-svelte/bindings/microsoft/ui/xaml/controls/Grid";
import { enableInputEvents } from "winui-svelte/input";

// The overlay windows' setup on the UI worker: it must run after `runOnUiThread`, on the thread whose
// message pump drives the windows. The controller's side is `controller-link.ts`.

// The web pointer events the overlay windows' raw elements take. Call once on the UI worker before
// the first overlay is mounted
export function prepareOverlayWindows() {
  registerControls({
    Border,
    Grid
  });
  enableInputEvents();
}
