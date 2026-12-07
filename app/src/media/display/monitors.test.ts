import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { Clock } from "@/media/clock.ts";

import { LEFT, MAIN } from "./display-fixtures.ts";
import type { RawDisplay } from "./monitor-structs.ts";
import { createMonitors, NO_DISPLAY_MESSAGE, watchDisplays } from "./monitors.ts";
import type { DisplayNative } from "./monitors.ts";

function createNative({
  displays,
  foreground,
  cursor
}: {
  displays: RawDisplay[];
  foreground?: string;
  cursor?: string;
}) {
  const state = {
    displays,
    foreground,
    cursor
  };
  const native: DisplayNative = {
    listRawDisplays: () => state.displays,
    foregroundDisplayName: () => state.foreground,
    cursorDisplayName: () => state.cursor
  };
  return {
    native,
    state
  };
}

describe("monitors", () => {
  it("lists, and finds the active display under the cursor, not the foreground window", () => {
    const { native } = createNative({
      displays: [MAIN, LEFT],
      foreground: LEFT.deviceName,
      cursor: MAIN.deviceName
    });
    const monitors = createMonitors({ native });
    assert.equal(monitors.all().length, 2);
    assert.equal(monitors.active().deviceName, MAIN.deviceName);
  });

  it("uses the foreground window's display when the cursor cannot be read", () => {
    const { native } = createNative({
      displays: [MAIN, LEFT],
      foreground: LEFT.deviceName
    });
    assert.equal(createMonitors({ native }).active().deviceName, LEFT.deviceName);
  });

  it("says so when there is no display", () => {
    const { native } = createNative({ displays: [] });
    assert.throws(() => createMonitors({ native }).active(), new RegExp(NO_DISPLAY_MESSAGE));
  });

  it("reconciles against the active display", () => {
    const { native, state } = createNative({
      displays: [MAIN, LEFT],
      foreground: MAIN.deviceName
    });
    const monitors = createMonitors({ native });
    const shared = monitors.all()[0];
    assert.ok(shared);
    state.displays = [MAIN];
    const current = monitors.reconcile({
      current: monitors.all(),
      display: shared
    });
    assert.equal(current.deviceName, MAIN.deviceName);
  });
});

describe("display watcher", () => {
  function createManualClock() {
    const ticks: (() => void)[] = [];
    const clock: Clock = {
      now: () => 0,
      setInterval(tick) {
        ticks.push(tick);
        return () => ticks.splice(ticks.indexOf(tick), 1);
      }
    };
    return {
      clock,
      fire() {
        for (const tick of ticks) {
          tick();
        }
      },
      get active() {
        return ticks.length;
      }
    };
  }

  it("reports a change once, and nothing while the list is steady", () => {
    const { native, state } = createNative({ displays: [MAIN] });
    const manual = createManualClock();
    const changes: number[] = [];
    watchDisplays({
      monitors: createMonitors({ native }),
      clock: manual.clock,
      onChange: current => changes.push(current.length)
    });
    manual.fire();
    assert.deepEqual(changes, []);
    state.displays = [MAIN, LEFT];
    manual.fire();
    manual.fire();
    assert.deepEqual(changes, [2]);
    state.displays = [MAIN];
    manual.fire();
    assert.deepEqual(changes, [2, 1]);
  });

  it("skips a moment with no displays, as Windows shows during a driver reset", () => {
    const { native, state } = createNative({ displays: [MAIN] });
    const manual = createManualClock();
    const changes: number[] = [];
    watchDisplays({
      monitors: createMonitors({ native }),
      clock: manual.clock,
      onChange: current => changes.push(current.length)
    });
    state.displays = [];
    manual.fire();
    state.displays = [MAIN];
    manual.fire();
    assert.deepEqual(changes, []);
    state.displays = [];
    manual.fire();
    state.displays = [MAIN, LEFT];
    manual.fire();
    assert.deepEqual(changes, [2]);
  });

  it("stops when told to", () => {
    const { native } = createNative({ displays: [MAIN] });
    const manual = createManualClock();
    const stop = watchDisplays({
      monitors: createMonitors({ native }),
      clock: manual.clock,
      onChange: () => undefined
    });
    stop();
    assert.equal(manual.active, 0);
  });
});
