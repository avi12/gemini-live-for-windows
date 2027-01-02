import type { Monitor } from "@/contracts/monitor.ts";
import { monitorName } from "@/contracts/monitor.ts";
import type { PillContext } from "@/pill/context.ts";
import { refreshAudioDevices } from "@/pill/menus/audio-devices.ts";
import { moveSession } from "@/pill/session/session-state.ts";
import { SessionEventKind } from "@/pill/session/state/session.ts";

function describeMonitor(monitor: Monitor) {
  const primary = monitor.isPrimary ? " (primary)" : "";
  return `${monitorName(monitor)}${primary} · ${monitor.width}×${monitor.height}`;
}

export function showOn({ context, monitor }: { context: PillContext; monitor: Monitor }) {
  const { state, deps } = context;
  state.pillMonitor = monitor;
  state.cameraProblem = null;
  state.displays = deps.displays.all();
  refreshAudioDevices(context);
  context.changed();
}

function share({ context, monitor }: { context: PillContext; monitor: Monitor }) {
  const { state, deps } = context;
  const { conversation } = state;
  const isIdle = conversation === undefined;
  if (isIdle) {
    // One that is being started is made on it
    moveSession({
      context,
      event: {
        kind: SessionEventKind.SHARE,
        monitor
      }
    });
    return;
  }

  conversation.share(monitor);
  deps.shareBorder.cover(monitor);
  deps.log(`sharing ${describeMonitor(monitor)}`);
}

export function shareDisplay({ context, displayId }: { context: PillContext; displayId: string }) {
  const monitor = context.deps.displays.all().find(display => display.deviceName === displayId);
  const isMissing = monitor === undefined;
  if (isMissing) {
    throw new Error(`There is no display '${displayId}'`);
  }

  share({
    context,
    monitor
  });
}

// Displays plugged in or out: keep sharing one that survived, and re-dock
export function onDisplaysChanged(context: PillContext) {
  const { state, deps } = context;
  state.displays = deps.displays.all();
  deps.log(`displays changed: ${state.displays.length}`);

  const shared = state.conversation?.monitor;
  const isSharing = shared !== undefined;
  if (isSharing) {
    // Re-share even when the display survived: its bounds may have moved
    share({
      context,
      monitor: deps.displays.reconcile({
        all: state.displays,
        display: shared
      })
    });
  }

  const { pillMonitor } = state;
  const isDocked = pillMonitor !== undefined;
  if (isDocked) {
    state.pillMonitor = deps.displays.reconcile({
      all: state.displays,
      display: pillMonitor
    });
  }

  context.changed();
}
