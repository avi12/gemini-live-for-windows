import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";
import type { Mic, MicEvent } from "@/pill/session/state/mic.ts";
import { isMicShut, MicEventKind, MicKind, OPEN_MIC, stepMic } from "@/pill/session/state/mic.ts";

const EVENTS: MicEvent[] = [
  { kind: MicEventKind.GREET },
  { kind: MicEventKind.HOLD },
  { kind: MicEventKind.RELEASE },
  ...[true, false].map(isMuted => ({
    kind: MicEventKind.CHOOSE,
    isMuted
  }))
];

const { states: MICS, steps: STEPS } = walkStates({
  starts: [OPEN_MIC],
  moves: EVENTS,
  next: ({ state, move }) =>
    stepMic({
      mic: state,
      event: move
    })
});

function after({ mic, kind }: { mic: Mic; kind: typeof MicEventKind.HOLD | typeof MicEventKind.RELEASE }) {
  return stepMic({
    mic,
    event: {
      kind
    }
  });
}

describe("the microphone, from every state with every event", () => {
  it("reaches every kind", () => {
    assert.deepEqual(new Set(MICS.map(({ kind }) => kind)), new Set(Object.values(MicKind)));
  });

  it("opens only when the person opens it, or a hold they had not muted before ends", () => {
    for (const { state, move, next } of STEPS) {
      const isOpened = isMicShut(state) && !isMicShut(next);
      if (!isOpened) {
        continue;
      }

      const isByPerson = move.kind === MicEventKind.CHOOSE && !move.isMuted;
      const isHoldOver = move.kind === MicEventKind.RELEASE && state.kind === MicKind.HELD && !state.isMutedAfter;
      assert.ok(isByPerson || isHoldOver, `${move.kind} from ${JSON.stringify(state)}`);
    }
  });

  it("is shut by every hold and every greeting, and gives back what the person chose", () => {
    for (const mic of MICS) {
      const held = after({
        mic,
        kind: MicEventKind.HOLD
      });
      assert.equal(isMicShut(held), true);
      const released = after({
        mic: held,
        kind: MicEventKind.RELEASE
      });
      const unheld = after({
        mic,
        kind: MicEventKind.RELEASE
      });
      assert.deepEqual(released, unheld);
    }

    for (const { move, next } of STEPS) {
      if (move.kind === MicEventKind.GREET) {
        assert.equal(isMicShut(next), true);
        assert.deepEqual(
          after({
            mic: next,
            kind: MicEventKind.RELEASE
          }),
          OPEN_MIC
        );
      }
    }
  });
});
