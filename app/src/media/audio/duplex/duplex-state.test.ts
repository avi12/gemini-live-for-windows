import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { devicesHeard, DuplexEventKind, DuplexKind, isOver, isWithout, NOT_OPEN, step } from "./duplex-state.ts";
import type { AudioDevices, DuplexEvent, DuplexState } from "./duplex-state.ts";

// Every state that any events can lead to, with every event on each

const DEFAULTS: AudioDevices = {
  microphoneId: null,
  speakerId: null
};
const HEADSET: AudioDevices = {
  microphoneId: "headset-mic",
  speakerId: "headset"
};

const EVENTS: DuplexEvent[] = [
  ...[DEFAULTS, HEADSET].map(devices => ({
    kind: DuplexEventKind.OPEN,
    devices,
    answer: Promise.withResolvers<void>()
  })),
  { kind: DuplexEventKind.OPENED },
  {
    kind: DuplexEventKind.FAILED,
    message: "Microphone access is off"
  },
  {
    kind: DuplexEventKind.BROKE,
    message: "The headset was unplugged"
  },
  {
    kind: DuplexEventKind.THREAD_ENDED,
    message: "The audio thread ended"
  },
  { kind: DuplexEventKind.CLOSE },
  { kind: DuplexEventKind.CLOSED }
];

const { states: STATES, steps: STEPS } = walkStates<DuplexState, DuplexEvent>({
  starts: [NOT_OPEN],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

describe("a conversation's audio, from every state with every event", () => {
  it("reaches every state", () => {
    assert.deepEqual([...new Set(STATES.map(({ kind }) => kind))].sort(), Object.values(DuplexKind).sort());
  });

  it("is heard on other devices only once they are open", () => {
    for (const { state, move, next } of STEPS) {
      const isHeardElsewhere = devicesHeard(next) !== devicesHeard(state) && devicesHeard(next) !== null;
      if (isHeardElsewhere) {
        assert.equal(move.kind, DuplexEventKind.OPENED);
        assert.equal(state.kind === DuplexKind.OPENING && state.devices, devicesHeard(next));
      }
    }
  });

  it("keeps its sound through every failure", () => {
    for (const { state, move, next } of STEPS) {
      if (move.kind === DuplexEventKind.FAILED) {
        assert.equal(devicesHeard(next), devicesHeard(state));
      }
    }
  });

  it("never swaps one opening for another, which would leave the first one's caller waiting", () => {
    for (const { state, next } of STEPS) {
      const isStillOpening = state.kind === DuplexKind.OPENING && next.kind === DuplexKind.OPENING;
      if (isStillOpening) {
        assert.equal(next.answer, state.answer);
        assert.equal(next.devices, state.devices);
      }
    }
  });

  it("knows that it broke off, so the same devices are opened again when they are asked for", () => {
    for (const { state, move, next } of STEPS) {
      const isBroken = move.kind === DuplexEventKind.BROKE && devicesHeard(state) !== null;
      if (isBroken) {
        assert.equal(devicesHeard(next), null);
        const isAnotherOpening = next.kind === DuplexKind.OPENING;
        const settled = isAnotherOpening
          ? step({
              state: next,
              event: {
                kind: DuplexEventKind.FAILED,
                message: "Speaker: not found"
              }
            })
          : next;
        for (const devices of [DEFAULTS, HEADSET]) {
          assert.ok(
            isWithout({
              state: settled,
              devices
            })
          );
        }
      }
    }
  });

  it("keeps the first reason its thread ended for, until it is closed", () => {
    for (const { state, move, next } of STEPS) {
      const isToldAgain = state.kind === DuplexKind.GONE && move.kind === DuplexEventKind.THREAD_ENDED;
      if (isToldAgain) {
        assert.equal(next, state);
      }

      const isJustGone = state.kind !== DuplexKind.GONE && next.kind === DuplexKind.GONE;
      if (isJustGone) {
        assert.equal(next.reason, move.kind === DuplexEventKind.THREAD_ENDED && move.message);
      }
    }
  });

  it("opens nothing more once its thread is gone", () => {
    for (const { state, next } of STEPS) {
      if (state.kind === DuplexKind.GONE) {
        assert.ok(isOver(next));
        assert.equal(devicesHeard(next), null);
      }
    }
  });

  it("opens nothing once it was told to close", () => {
    for (const { state, next } of STEPS) {
      if (isOver(state)) {
        assert.ok(isOver(next));
      }
    }
  });

  it("can be closed from everywhere", () => {
    for (const { state, move, next } of STEPS) {
      if (move.kind === DuplexEventKind.CLOSE) {
        assert.ok(isOver(next), `from ${state.kind}`);
      }

      const isLetGo = move.kind === DuplexEventKind.CLOSED && isOver(state);
      if (isLetGo) {
        assert.equal(next.kind, DuplexKind.CLOSED);
      }
    }
  });
});
