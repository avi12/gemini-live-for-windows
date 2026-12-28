import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { orbRegionOf, restRegionOf } from "./window-region.ts";

const ROOT = {
  x: 0,
  y: 0,
  width: 504,
  height: 480
};

const RISE_ROOM = 24;

describe("window region", () => {
  it("at rest is the content above the rise room", () => {
    assert.deepEqual(
      restRegionOf({
        root: ROOT,
        room: RISE_ROOM
      }),
      {
        x: 0,
        y: 0,
        width: 504,
        height: 456
      }
    );
  });

  it("is the orb with a small margin", () => {
    assert.deepEqual(
      orbRegionOf({
        pill: {
          x: 410,
          y: 396,
          width: 76,
          height: 76
        },
        root: ROOT
      }),
      {
        x: 409,
        y: 395,
        width: 78,
        height: 78
      }
    );
  });

  it("counts from the content's top-left when the content sits low in the window", () => {
    assert.deepEqual(
      orbRegionOf({
        pill: {
          x: 410,
          y: 612,
          width: 76,
          height: 76
        },
        root: {
          x: 0,
          y: 596,
          width: 504,
          height: 124
        }
      }),
      {
        x: 409,
        y: 15,
        width: 78,
        height: 78
      }
    );
  });
});
