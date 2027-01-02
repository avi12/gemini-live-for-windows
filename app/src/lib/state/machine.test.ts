import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createMachine, StateLeftError } from "@/lib/state/machine.ts";
import type { Change } from "@/lib/state/machine.ts";

interface Door {
  kind: "shut" | "open";
  knocks: number;
}

type DoorEvent = "open" | "shut" | "knock";

const SHUT: Door = {
  kind: "shut",
  knocks: 0
};

function stepDoor({ state, event }: { state: Door; event: DoorEvent }) {
  if (event === "knock") {
    return {
      ...state,
      knocks: state.knocks + 1
    };
  }

  const kind = event === "open" ? "open" : "shut";
  const next: Door = {
    kind,
    knocks: 0
  };
  return kind === state.kind ? state : next;
}

function createDoor(follow: (change: Change<Door, DoorEvent>) => void = () => undefined) {
  return createMachine<Door, DoorEvent>({
    initial: SHUT,
    step: stepDoor,
    stayOf: ({ kind }) => kind,
    follow
  });
}

describe("a state machine", () => {
  it("finishes one event before it takes the next, whoever sends it", () => {
    const seen: string[] = [];
    const door = createDoor(({ last, state, event }) => {
      seen.push(`${event}: ${last.kind} to ${state.kind}`);

      if (event === "open") {
        door.send("shut");
        // Still the state this change made: the event just sent waits
        seen.push(`in between: ${door.state.kind}`);
      }
    });
    door.send("open");
    assert.deepEqual(seen, ["open: shut to open", "in between: open", "shut: open to shut"]);
    assert.equal(door.state.kind, "shut");
  });

  it("aborts the work of a stay the moment it is left", () => {
    const signals: AbortSignal[] = [];
    const door = createDoor(({ signal }) => signals.push(signal));
    door.send("open");
    door.send("knock");
    const [opened, knocked] = signals;
    assert.equal(opened, knocked, "a knock changes the state, not the stay");
    assert.equal(opened?.aborted, false);

    door.send("shut");
    assert.equal(opened?.aborted, true);
    assert.ok(opened?.reason instanceof StateLeftError);
    assert.equal(door.signal.aborted, false);
  });

  it("gives every stay a signal of its own, also in a state it was in before", () => {
    const door = createDoor();
    const first = door.signal;
    door.send("open");
    door.send("shut");
    assert.equal(first.aborted, true);
    assert.equal(door.signal.aborted, false);
  });

  it("takes the events that wait behind one whose follower throws, then tells the sender", () => {
    const door = createDoor(({ event }) => {
      if (event === "open") {
        door.send("knock");
        throw new Error("The hinge broke");
      }
    });
    assert.throws(() => door.send("open"), /hinge/);
    assert.deepEqual(door.state, {
      kind: "open",
      knocks: 1
    });

    door.send("shut");
    assert.equal(door.state.kind, "shut");
  });

  it("says so when events set each other off without end, and works on after it", () => {
    let isEchoing = true;
    const door = createDoor(() => {
      if (isEchoing) {
        door.send("knock");
      }
    });
    assert.throws(() => door.send("knock"), /without end/);

    isEchoing = false;
    door.send("open");
    assert.equal(door.state.kind, "open");
  });
});
