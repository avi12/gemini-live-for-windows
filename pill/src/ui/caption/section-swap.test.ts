import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SwapKind, swapOf, swapStep } from "@/ui/caption/section-swap.ts";
import type { Reached } from "@/ui/caption/section-swap.ts";
import { Motion } from "@/ui/motion/motion.ts";

const SECTIONS = ["conversation", "voices", "connect"] as const;
type Section = (typeof SECTIONS)[number];

// Every section the card can be asked for, over everything it can have got to
const STATES = SECTIONS.flatMap(section =>
  SECTIONS.flatMap(from =>
    [true, false].map(isAtRest => ({
      section,
      reached: {
        section: from,
        isAtRest
      }
    }))
  )
);

// The card left alone with one section: what it goes through until it rests
function settle({ section, reached }: { section: Section; reached: Reached<Section> }) {
  const kinds: string[] = [];
  let current = reached;
  for (;;) {
    const kind = swapOf({
      section,
      reached: current
    });
    kinds.push(kind);

    if (kind === SwapKind.RESTING) {
      return {
        kinds,
        reached: current
      };
    }

    current = swapStep({
      kind,
      section
    }).reached;
  }
}

describe("the card's sections taking turns", () => {
  it("always comes to rest on the section asked for, whatever it was in the middle of", () => {
    for (const state of STATES) {
      const settled = settle(state);
      assert.equal(settled.reached.section, state.section);
      assert.equal(settled.reached.isAtRest, true);
    }
  });

  it("takes one section out before the next comes in, and glides before it rests", () => {
    for (const state of STATES) {
      const { kinds } = settle(state);
      const isSwapped = state.section !== state.reached.section;
      assert.equal(kinds[0] === SwapKind.LEAVING, isSwapped);

      if (isSwapped) {
        assert.deepEqual(kinds, [SwapKind.LEAVING, SwapKind.ARRIVING, SwapKind.RESTING]);
      }
    }
  });

  it("brings the next section in at once, and glides for as long as the swap's motion", () => {
    const leaving = swapStep({
      kind: SwapKind.LEAVING,
      section: "voices"
    });
    const arriving = swapStep({
      kind: SwapKind.ARRIVING,
      section: "voices"
    });
    assert.equal(leaving.milliseconds, 0);
    assert.equal(arriving.milliseconds, Motion.SWAP_MILLISECONDS);
  });
});
