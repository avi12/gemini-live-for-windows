import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { FoldEvent, FoldKind, isFoldedForm, isFoldGliding, nextFold } from "@/ui/fold/fold-state.ts";

const KINDS = Object.values(FoldKind);

describe("the pill's fold", () => {
  it("turns round on every click, in the middle of a glide too, and glides there", () => {
    for (const kind of KINDS) {
      const next = nextFold({
        kind,
        event: FoldEvent.CLICKED
      });
      assert.equal(isFoldedForm(next), !isFoldedForm(kind), kind);
      assert.equal(isFoldGliding(next), true, kind);
    }
  });

  it("comes to rest in the form it was gliding to", () => {
    for (const kind of KINDS) {
      const next = nextFold({
        kind,
        event: FoldEvent.GLIDED
      });
      assert.equal(isFoldedForm(next), isFoldedForm(kind), kind);
      assert.equal(isFoldGliding(next), false, kind);
    }
  });

  it("reaches every form from the unfolded pill", () => {
    const reached = new Set<FoldKind>([FoldKind.UNFOLDED]);
    for (const kind of reached) {
      for (const event of Object.values(FoldEvent)) {
        reached.add(
          nextFold({
            kind,
            event
          })
        );
      }
    }

    assert.deepEqual([...reached].toSorted(), KINDS.toSorted());
  });
});
