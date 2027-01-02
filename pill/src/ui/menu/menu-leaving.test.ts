import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { leaveBy, LeavingKind, STAYING } from "@/ui/menu/menu-leaving.ts";
import type { Leaving } from "@/ui/menu/menu-leaving.ts";

const CHOSEN: Leaving<string> = { kind: LeavingKind.CHOSEN };
const DISMISSED: Leaving<string> = {
  kind: LeavingKind.DISMISSED,
  visual: "the surface that sinks"
};
const WAYS = [CHOSEN, DISMISSED];

describe("how a menu goes away", () => {
  it("goes the way that comes first", () => {
    for (const way of WAYS) {
      assert.equal(
        leaveBy({
          leaving: STAYING,
          way
        }),
        way
      );
    }
  });

  it("keeps to it: a click on an item that is already sinking must not lose what is put back", () => {
    for (const leaving of WAYS) {
      for (const way of WAYS) {
        assert.equal(
          leaveBy({
            leaving,
            way
          }),
          leaving
        );
      }
    }
  });
});
