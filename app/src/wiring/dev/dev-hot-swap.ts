import type { SWAPPED_EVENT, SwappedEvent } from "winui-svelte/runner";

// Only the event's type is imported: the runner's module pulls in Vite, which the bundle must not carry
const swappedEvent: typeof SWAPPED_EVENT = "winui:swapped";

// The part of Vite's `import.meta.hot` used here; it exists only while the module server runs the code
interface HotContext {
  on(event: typeof SWAPPED_EVENT, listener: (event: SwappedEvent) => void): void;
}

declare global {
  interface ImportMeta {
    readonly hot?: HotContext;
  }
}

export type SwapListener = (event: SwappedEvent) => void;

// Kept through swaps of this file (a `const` made by `new`), so a rebuild registered earlier still runs
const listeners = new Set<SwapListener>();

// Registered again each time this file evaluates; Vite drops the previous evaluation's listener
import.meta.hot?.on(swappedEvent, event => {
  for (const listener of listeners) {
    listener(event);
  }
});

// While `bun run dev` runs, calls `listener` after each saved file was swapped in; the returned
// function stops. In the bundle nothing is ever swapped, so it is never called.
export function onDevSwap(listener: SwapListener) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
