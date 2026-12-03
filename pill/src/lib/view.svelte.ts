import {
  EMPTY_PILL_VIEW,
  pillActionSchema,
  pillViewSchema,
  previewFramesPerSecond,
  VIEW_NAME
} from "@gemini-live/protocol/view";
import type { PillAction, PillView, WindowProtocol } from "@gemini-live/protocol/view";
import { hostState } from "winui-svelte/state";
import type { HostChannel, HostState } from "winui-svelte/state";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";

type PillChannel = HostChannel<PillAction, WindowProtocol>;

interface Connection {
  channel: PillChannel;
  state: HostState<PillView>;
}

// The link to the host and whether its snapshot passed
class ViewConnection {
  current: Connection | undefined = $state.raw();
  isValid = $state(false);
}

// Kept through dev hot swaps: losing it leaves the window reading the empty view, hidden
const live = keptAcrossSwaps({
  name: "lib/view",
  create: () => new ViewConnection()
});

function reportProblem(message: string) {
  process.stderr.write(`pill: ${message}\n`);
}

function readConnection() {
  const { current } = live;
  if (!current) {
    throw new Error("the pill view is not connected: call connectView first");
  }

  return current;
}

function readLiveView() {
  const current = live.current?.state.current;
  const isSnapshotUsable = live.isValid && current !== undefined;
  if (!isSnapshotUsable) {
    return EMPTY_PILL_VIEW;
  }

  return current;
}

async function validateSnapshot(state: HostState<PillView>) {
  const parsed = pillViewSchema.safeParse(await state.ready);
  if (!parsed.success) {
    reportProblem(`the host's view snapshot is invalid: ${parsed.error.message}`);
    return;
  }

  live.isValid = true;
}

function createView() {
  const target = { ...EMPTY_PILL_VIEW };
  for (const key of pillViewSchema.keyof().options) {
    Object.defineProperty(target, key, {
      enumerable: true,
      get: () => readLiveView()[key]
    });
  }

  return target;
}

/**
 * The host's state, read-only and reactive: each property reads the live snapshot, patched in place.
 * Before the first valid snapshot it reads as an empty, hidden pill (isShown is false), so no read
 * needs a null check and the window, which must exist from the start, stays hidden.
 */
export const view = createView();

export const pillPreview = {
  get framesPerSecond() {
    return previewFramesPerSecond(view);
  }
};

// Resolves once the host's first snapshot is in and checked, so the window starts on a settled view
export async function connectView({ channel }: { channel: PillChannel }) {
  const state = hostState<PillView>({
    channel,
    name: VIEW_NAME
  });
  live.current = {
    channel,
    state
  };
  await validateSnapshot(state);
}

export async function sendAction(action: PillAction) {
  const parsed = pillActionSchema.safeParse(action);
  if (!parsed.success) {
    reportProblem(`dropped an invalid action: ${parsed.error.message}`);
    return;
  }

  try {
    await readConnection().channel.send(parsed.data);
  } catch (error) {
    reportProblem(`the host refused ${action.kind}: ${String(error)}`);
  }
}
