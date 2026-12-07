import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { LEFT, MAIN, raw, REFRESH_60_HERTZ, RIGHT } from "./display-fixtures.ts";
import { displayNamed, haveDisplaysChanged, orderDisplays, reconcileDisplay } from "./monitor-layout.ts";

const NUMBER_3 = 3;
const NUMBER_120 = 120;

describe("display order", () => {
  it("numbers left to right from 1, whatever order Windows listed them", () => {
    const monitors = orderDisplays([RIGHT, MAIN, LEFT]);
    assert.deepEqual(
      monitors.map(monitor => [monitor.index, monitor.deviceName]),
      [
        [1, LEFT.deviceName],
        [2, MAIN.deviceName],
        [NUMBER_3, RIGHT.deviceName]
      ]
    );
  });

  it("breaks a tie on the left edge top to bottom", () => {
    const upper = raw({
      name: "upper",
      left: 100,
      top: 0
    });
    const lower = raw({
      name: "lower",
      left: 100,
      top: 1080
    });
    assert.deepEqual(
      orderDisplays([lower, upper]).map(monitor => monitor.deviceName),
      ["upper", "lower"]
    );
  });

  it("converts the rectangle to a position and a size, keeping the work edges", () => {
    const [monitor] = orderDisplays([LEFT]);
    assert.deepEqual(monitor, {
      deviceName: LEFT.deviceName,
      index: 1,
      isPrimary: false,
      x: -3840,
      y: -134,
      width: 3840,
      height: 2160,
      workRight: 0,
      workBottom: 1978,
      refreshRateHertz: REFRESH_60_HERTZ
    });
  });

  it("carries each display's refresh rate", () => {
    const fast = raw({
      name: "fast",
      left: 0,
      refreshRateHertz: NUMBER_120
    });
    assert.equal(orderDisplays([fast])[0]?.refreshRateHertz, NUMBER_120);
  });

  it("treats a rate of 0 or 1 as unknown and reads 60", () => {
    for (const unknown of [0, 1]) {
      const display = raw({
        name: "unknown",
        left: 0,
        refreshRateHertz: unknown
      });
      assert.equal(orderDisplays([display])[0]?.refreshRateHertz, REFRESH_60_HERTZ);
    }
  });

  it("sees a refresh rate change as a display change", () => {
    const before = orderDisplays([
      raw({
        name: "main",
        left: 0
      })
    ]);
    const after = orderDisplays([
      raw({
        name: "main",
        left: 0,
        refreshRateHertz: NUMBER_120
      })
    ]);
    assert.equal(
      haveDisplaysChanged({
        before,
        after
      }),
      true
    );
  });

  it("lists a display once when two devices map to it", () => {
    assert.equal(orderDisplays([MAIN, MAIN]).length, 1);
  });

  it("skips a display with no area rather than failing", () => {
    const empty = raw({
      name: "ghost",
      left: 5,
      width: 0
    });
    assert.deepEqual(
      orderDisplays([empty, MAIN]).map(monitor => monitor.deviceName),
      [MAIN.deviceName]
    );
  });

  it("is empty for no displays", () => {
    assert.deepEqual(orderDisplays([]), []);
  });
});

describe("display lookup", () => {
  const all = orderDisplays([LEFT, MAIN, RIGHT]);

  it("finds a display by the name Windows gave it", () => {
    assert.equal(
      displayNamed({
        all,
        deviceName: RIGHT.deviceName
      })?.index,
      NUMBER_3
    );
  });

  it("falls back to the primary one when the name is gone or missing", () => {
    assert.equal(
      displayNamed({
        all,
        deviceName: "gone"
      })?.deviceName,
      MAIN.deviceName
    );
    assert.equal(
      displayNamed({
        all,
        deviceName: undefined
      })?.deviceName,
      MAIN.deviceName
    );
  });

  it("falls back to the first when none is primary, and to nothing when empty", () => {
    const noPrimary = orderDisplays([
      raw({
        name: "a",
        left: 0
      })
    ]);
    assert.equal(
      displayNamed({
        all: noPrimary,
        deviceName: "x"
      })?.deviceName,
      "a"
    );
    assert.equal(
      displayNamed({
        all: [],
        deviceName: "x"
      }),
      undefined
    );
  });
});

describe("reconcile", () => {
  const before = orderDisplays([LEFT, MAIN, RIGHT]);

  it("returns the current version of the same physical display after the numbering moved", () => {
    const after = orderDisplays([MAIN, RIGHT]);
    const shared = before.find(monitor => monitor.deviceName === MAIN.deviceName);
    assert.ok(shared);
    const current = reconcileDisplay({
      all: after,
      display: shared,
      fallback() {
        throw new Error("must not fall back");
      }
    });
    assert.equal(current.index, 1);
    assert.equal(current.deviceName, MAIN.deviceName);
  });

  it("falls back to the active display when the shared one was unplugged", () => {
    const after = orderDisplays([MAIN, RIGHT]);
    const unplugged = before.find(monitor => monitor.deviceName === LEFT.deviceName);
    assert.ok(unplugged);
    const fallback = after[0];
    assert.ok(fallback);
    assert.equal(
      reconcileDisplay({
        all: after,
        display: unplugged,
        fallback: () => fallback
      }),
      fallback
    );
  });
});

describe("change detection", () => {
  it("is false for the same list, true for a count, a move or a resize", () => {
    const base = orderDisplays([LEFT, MAIN]);
    assert.equal(
      haveDisplaysChanged({
        before: base,
        after: orderDisplays([LEFT, MAIN])
      }),
      false
    );
    assert.equal(
      haveDisplaysChanged({
        before: base,
        after: orderDisplays([MAIN])
      }),
      true
    );
    assert.equal(
      haveDisplaysChanged({
        before: base,
        after: orderDisplays([
          LEFT,
          {
            ...MAIN,
            left: 10
          }
        ])
      }),
      true
    );
    assert.equal(
      haveDisplaysChanged({
        before: base,
        after: orderDisplays([
          LEFT,
          {
            ...MAIN,
            right: MAIN.right + 1
          }
        ])
      }),
      true
    );
  });
});
