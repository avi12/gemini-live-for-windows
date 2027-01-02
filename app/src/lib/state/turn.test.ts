import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createTurn } from "@/lib/state/turn.ts";

describe("a turn", () => {
  it("is followed once, when every change in it is made", () => {
    const facts = {
      card: "voices",
      engine: "none"
    };
    const seen: string[] = [];
    const turn = createTurn({ follow: () => seen.push(`${facts.card} on ${facts.engine}`) });
    turn.run(() => {
      facts.card = "none";
      turn.changed();
      turn.run(() => {
        facts.engine = "google";
        turn.changed();
      });
    });
    assert.deepEqual(seen, ["none on google"]);
  });

  it("follows a change made on its own right away", () => {
    let follows = 0;
    const turn = createTurn({
      follow() {
        follows += 1;
      }
    });
    turn.changed();
    turn.changed();
    assert.equal(follows, 2);
  });

  it("goes on following until nothing changes any more", () => {
    let waiting = 2;
    const turn = createTurn({
      follow() {
        const isLeft = waiting > 0;
        if (isLeft) {
          waiting -= 1;
          turn.changed();
        }
      }
    });
    turn.changed();
    assert.equal(waiting, 0);
  });

  it("follows what a broken change did, and answers what a change gives back", () => {
    let follows = 0;
    const turn = createTurn({
      follow() {
        follows += 1;
      }
    });
    assert.throws(
      () =>
        turn.run(() => {
          turn.changed();
          throw new Error("The engine could not be made");
        }),
      /engine/
    );
    assert.equal(follows, 1);
    assert.equal(
      turn.run(() => "made"),
      "made"
    );
  });

  it("says so when it would go on without end, and works on after it", () => {
    let isEchoing = true;
    let follows = 0;
    const turn = createTurn({
      follow() {
        follows += 1;

        if (isEchoing) {
          turn.changed();
        }
      }
    });
    assert.throws(() => turn.changed(), /without end/);

    isEchoing = false;
    follows = 0;
    turn.changed();
    assert.equal(follows, 1);
  });
});
