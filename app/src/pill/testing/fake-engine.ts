import type { EngineKind, LiveEngine, LiveEvent, LiveEventListener } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { subscribe } from "@/pill/testing/subscribe.ts";

// How the next start of a fake engine ends: held until `gate` settles, then failing with `fail`
interface FakeStartControl {
  fail: Error | undefined;
  gate: Promise<void> | undefined;
}

function createFakeStartControl() {
  const control: FakeStartControl = {
    fail: undefined,
    gate: undefined
  };
  return control;
}

async function waitForFakeStart(startControl: FakeStartControl) {
  await startControl.gate;

  const { fail } = startControl;
  if (fail) {
    throw fail;
  }
}

function createFakeSubscriptions({ listeners }: { listeners: Set<LiveEventListener> }) {
  return {
    onEvent: listener =>
      subscribe({
        listeners,
        listener
      })
  } satisfies Pick<LiveEngine, "onEvent">;
}

// A conversation engine the test drives by hand: it counts starts and disposals, and `emit` plays
// an event to whoever listens
export function createFakeEngine({
  kind,
  monitor,
  hasLevels = false,
  leave = () => Promise.resolve()
}: {
  kind: EngineKind;
  monitor: Monitor;
  hasLevels?: boolean;
  // How long it takes to go once it is let go of
  leave?: () => Promise<void>;
}) {
  const listeners = new Set<LiveEventListener>();
  const startControl = createFakeStartControl();
  // Whether the camera opens, and when it says so, for a test to stage a refused or a slow one
  const cameraControl = {
    isOpenable: true,
    answered: Promise.resolve()
  };
  const calls = {
    started: 0,
    disposed: 0,
    // Of the disposals, those that are over
    gone: 0
  };

  let shared = monitor;
  let isCameraShared = false;
  const engine: LiveEngine = {
    kind,
    reportsLevels: hasLevels,
    get monitor() {
      return shared;
    },
    get isCameraShared() {
      return isCameraShared;
    },
    isMuted: true,
    region: undefined,
    ...createFakeSubscriptions({ listeners }),
    // A camera that won't open (access denied, unplugged) leaves the screen shared, as the real one does
    async useCamera(isOn) {
      await cameraControl.answered;
      const isRefused = isOn && !cameraControl.isOpenable;
      if (isRefused) {
        return false;
      }

      isCameraShared = isOn;
      return true;
    },
    start() {
      calls.started += 1;
      return waitForFakeStart(startControl);
    },
    share(next) {
      engine.region = undefined;
      shared = next;
    },
    async dispose() {
      calls.disposed += 1;
      await leave();
      calls.gone += 1;
    }
  };

  return {
    engine,
    calls,
    startControl,
    cameraControl,
    emit(event: LiveEvent) {
      for (const listener of listeners) {
        listener(event);
      }
    }
  };
}

export type FakeEngine = ReturnType<typeof createFakeEngine>;
