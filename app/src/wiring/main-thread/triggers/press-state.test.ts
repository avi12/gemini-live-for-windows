import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeySource } from "@/entry/activation/protocol.ts";
import type { KeyTriggerPayload } from "@/entry/activation/protocol.ts";
import { walkStates } from "@/lib/state-walk.ts";
import {
  FORWARDED_ECHO_MILLISECONDS,
  NO_PRESS_YET,
  PressEventKind,
  PressVerdict,
  REPEAT_ECHO_UNTIL_MILLISECONDS,
  StartPhase,
  stepPress
} from "@/wiring/main-thread/triggers/press-state.ts";
import type { PressState } from "@/wiring/main-thread/triggers/press-state.ts";

// Inside the 3.3 to 3.5 s the shell was measured to repeat a press after
const REPEAT_DELAY_MILLISECONDS = 3400;
const QUICK_MILLISECONDS = 2000;
const WAITS = [QUICK_MILLISECONDS, REPEAT_DELAY_MILLISECONDS, FORWARDED_ECHO_MILLISECONDS];

// The presses so far, at the time of the last
interface Moment {
  presses: PressState;
  at: number;
}

// Time passes, and then the key is pressed, the pill comes up, or the app begins to end
interface Move {
  wait: number;
  press: KeyTriggerPayload | undefined;
  other?: typeof PressEventKind.PILL_UP | typeof PressEventKind.LEFT;
}

const PRESSES = Object.values(KeyTrigger).flatMap(trigger =>
  Object.values(KeySource).map(source => ({
    trigger,
    source
  }))
);
const MOVES: Move[] = [
  ...PRESSES.flatMap(press =>
    WAITS.map(wait => ({
      wait,
      press
    }))
  ),
  ...[PressEventKind.PILL_UP, PressEventKind.LEFT].flatMap(other =>
    WAITS.map(wait => ({
      wait,
      press: undefined,
      other
    }))
  )
];

function after({ state, move: { wait, press, other = PressEventKind.PILL_UP } }: { state: Moment; move: Move }) {
  const later = state.at + wait;
  const moment: Moment = {
    at: later,
    presses: stepPress({
      state: state.presses,
      event: press
        ? {
            kind: PressEventKind.PRESSED,
            press,
            at: later
          }
        : { kind: other }
    })
  };
  return moment;
}

const { states: MOMENTS, steps: STEPS } = walkStates<Moment, Move>({
  starts: [
    {
      presses: NO_PRESS_YET,
      at: 0
    }
  ],
  moves: MOVES,
  next: after,
  // How long ago each press was, as the time itself never stops changing; one too old has no say
  nameOf: ({ presses: { phase, fastPresses }, at }) =>
    JSON.stringify([
      phase,
      fastPresses
        .filter(fastPress => at - fastPress.at < FORWARDED_ECHO_MILLISECONDS)
        .map(fastPress => [fastPress.trigger, fastPress.isRepeated, at - fastPress.at])
    ])
});

const PRESS_STEPS = STEPS.flatMap(({ state, move, next }) => {
  const { press } = move;
  const isFollowed = state.presses.phase !== StartPhase.LEAVING;
  return press && isFollowed
    ? [
        {
          state,
          press,
          next
        }
      ]
    : [];
});

describe("a press of the key, from every state", () => {
  it("is asked about in every phase", () => {
    assert.deepEqual(new Set(MOMENTS.map(({ presses }) => presses.phase)), new Set(Object.values(StartPhase)));
  });

  it("counts, once the pill is up, unless the shell tells of a fast-path press again", () => {
    for (const { state, press, next } of PRESS_STEPS) {
      const isUp = state.presses.phase === StartPhase.UP;
      const canBeEcho = state.presses.fastPresses.some(({ trigger }) => trigger === press.trigger);
      const hasToCount = isUp && !canBeEcho;
      if (hasToCount) {
        assert.equal(next.presses.verdict, PressVerdict.COUNTED);
      }
    }
  });

  it("is the one that asked for the pill, when it is a tap and the pill is on its way", () => {
    for (const { state, press, next } of PRESS_STEPS) {
      const isAskedAgain = press.trigger === KeyTrigger.TAP && state.presses.phase === StartPhase.ASKED;
      if (isAskedAgain) {
        assert.notEqual(next.presses.verdict, PressVerdict.COUNTED);
      }
    }
  });

  it("is counted once, when the fast path heard it and the shell repeats or forwards it", () => {
    for (const { press, next } of PRESS_STEPS) {
      const isHeard = press.source === KeySource.FAST_PATH && next.presses.verdict !== PressVerdict.ECHO;
      if (!isHeard) {
        continue;
      }

      for (const source of [KeySource.FAST_PATH, KeySource.FORWARDED]) {
        const echo = after({
          state: next,
          move: {
            wait: REPEAT_DELAY_MILLISECONDS,
            press: {
              trigger: press.trigger,
              source
            }
          }
        });
        assert.equal(echo.presses.verdict, PressVerdict.ECHO);
      }
    }
  });

  it("asks for the pill when it is a tap or a hold, and never takes the pill for gone", () => {
    for (const { state, press, next } of PRESS_STEPS) {
      const isAsking = press.trigger !== KeyTrigger.HOLD_STOP && state.presses.phase === StartPhase.STARTING;
      const isEcho = next.presses.verdict === PressVerdict.ECHO;
      const expected = isAsking && !isEcho ? StartPhase.ASKED : state.presses.phase;
      assert.equal(next.presses.phase, expected);
    }
  });
});

describe("an app on its way out", () => {
  it("leaves every press to the next copy, and never comes back", () => {
    for (const { state, next } of STEPS) {
      const isLeaving = state.presses.phase === StartPhase.LEAVING;
      if (isLeaving) {
        assert.equal(next.presses.phase, StartPhase.LEAVING);
        assert.equal(next.presses.verdict, PressVerdict.LEFT_TO_COPY);
      }
    }
  });
});

describe("a press the shell has already told of again", () => {
  it("takes no later press of the person's with it", () => {
    const tap = {
      trigger: KeyTrigger.TAP,
      source: KeySource.FAST_PATH
    };
    // The person taps, the shell repeats it, and the person taps again while it still could have
    const tapTimes = [0, REPEAT_DELAY_MILLISECONDS, REPEAT_ECHO_UNTIL_MILLISECONDS - 1];
    const verdicts: (PressVerdict | undefined)[] = [];
    let presses: PressState = {
      ...NO_PRESS_YET,
      phase: StartPhase.UP
    };
    for (const tappedAt of tapTimes) {
      presses = stepPress({
        state: presses,
        event: {
          kind: PressEventKind.PRESSED,
          press: tap,
          at: tappedAt
        }
      });
      verdicts.push(presses.verdict);
    }

    assert.deepEqual(verdicts, [PressVerdict.COUNTED, PressVerdict.ECHO, PressVerdict.COUNTED]);
  });
});
