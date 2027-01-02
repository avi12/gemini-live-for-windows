import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { LinkEventKind, LinkKind, step } from "./capture-link-state.ts";
import type { LinkEvent, LinkState } from "./capture-link-state.ts";

// Every state that any events can lead to, with every event on each. Threads are told apart by name.

const THREADS = ["first", "second"];
const EVENTS: LinkEvent<string>[] = [
  ...THREADS.flatMap(thread =>
    [LinkEventKind.STARTED, LinkEventKind.ENDED, LinkEventKind.RESTED].map(kind => ({
      kind,
      thread
    }))
  ),
  { kind: LinkEventKind.DISPOSE }
];

const { states: STATES, steps: STEPS } = walkStates<LinkState<string>, LinkEvent<string>>({
  starts: [{ kind: LinkKind.IDLE }],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

describe("the screen capture link's thread, from every state with every event", () => {
  it("reaches every state, with either thread", () => {
    assert.deepEqual([...new Set(STATES.map(({ kind }) => kind))].sort(), Object.values(LinkKind).sort());
    const running = STATES.flatMap(state => (state.kind === LinkKind.RUNNING ? [state.thread] : []));
    assert.deepEqual(running.sort(), THREADS);
  });

  it("lets a running thread go only for its own end or rest, or a dispose", () => {
    for (const { state, move, next } of STEPS) {
      const isLetGo = state.kind === LinkKind.RUNNING && next !== state;
      if (isLetGo) {
        const isDispose = move.kind === LinkEventKind.DISPOSE;
        const isItsOwn = !isDispose && move.kind !== LinkEventKind.STARTED && move.thread === state.thread;
        assert.ok(isItsOwn || isDispose);
      }
    }
  });

  it("stays disposed", () => {
    for (const { state, next } of STEPS) {
      if (state.kind === LinkKind.DISPOSED) {
        assert.equal(next.kind, LinkKind.DISPOSED);
      }
    }
  });
});
