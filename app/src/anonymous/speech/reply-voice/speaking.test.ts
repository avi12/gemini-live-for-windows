import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  type Speaking,
  type SpeakingEvent,
  SpeakingEventKind,
  SpeakingKind,
  step
} from "@/anonymous/speech/reply-voice/speaking.ts";
import { walkStates } from "@/lib/state-walk.ts";

type State = Speaking<string>;

// Two are enough: the one being said, and one that was replaced and ends too, only later
const SAMPLES = ["ursa", "vega"];

const MOVES: SpeakingEvent<string>[] = [
  { kind: SpeakingEventKind.SENTENCES },
  { kind: SpeakingEventKind.STOP_SAMPLE },
  { kind: SpeakingEventKind.ALL_SAID },
  { kind: SpeakingEventKind.CUT },
  ...SAMPLES.flatMap(sample => [
    {
      kind: SpeakingEventKind.PLAY_SAMPLE,
      sample
    },
    {
      kind: SpeakingEventKind.SAMPLE_SAID,
      sample
    }
  ])
];

const STARTS: State[] = [{ kind: SpeakingKind.IDLE }];
const { states, steps } = walkStates({
  starts: STARTS,
  moves: MOVES,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

function isSaying({ state, sample }: { state: State; sample: string }) {
  return state.kind === SpeakingKind.SAMPLE && state.sample === sample;
}

describe("what is being said, from every state with every event", () => {
  it("reaches every kind of state", () => {
    assert.deepEqual([...new Set(states.map(({ kind }) => kind))].sort(), Object.values(SpeakingKind).sort());
  });

  it("passes over the end of a sample that was replaced or cut off", () => {
    for (const { state, move, next } of steps) {
      const isLate =
        move.kind === SpeakingEventKind.SAMPLE_SAID &&
        !isSaying({
          state,
          sample: move.sample
        });
      if (isLate) {
        assert.equal(next, state);
      }
    }
  });

  it("says a sample at once, whatever it cuts into, as a stay of its own", () => {
    for (const { state, move, next } of steps) {
      if (move.kind === SpeakingEventKind.PLAY_SAMPLE) {
        assert.ok(
          isSaying({
            state: next,
            sample: move.sample
          })
        );
        assert.notEqual(next, state);
      }
    }
  });

  it("goes on with the sentences after a sample, however it ended", () => {
    for (const { state, move, next } of steps) {
      const isSampleOver =
        state.kind === SpeakingKind.SAMPLE && next.kind !== SpeakingKind.SAMPLE && move.kind !== SpeakingEventKind.CUT;
      if (isSampleOver) {
        assert.equal(next.kind, SpeakingKind.REPLY);
      }
    }
  });

  it("lets new sentences wait for what is being said", () => {
    for (const { state, move, next } of steps) {
      const isWaiting = move.kind === SpeakingEventKind.SENTENCES && state.kind !== SpeakingKind.IDLE;
      if (isWaiting) {
        assert.equal(next, state);
      }
    }
  });

  it("falls silent only when all is said, or on a cut", () => {
    for (const { state, move, next } of steps) {
      if (move.kind === SpeakingEventKind.CUT) {
        assert.equal(next.kind, SpeakingKind.IDLE);
        continue;
      }

      const isSilentNow = state.kind !== SpeakingKind.IDLE && next.kind === SpeakingKind.IDLE;
      if (isSilentNow) {
        assert.equal(move.kind, SpeakingEventKind.ALL_SAID);
      }
    }
  });
});
