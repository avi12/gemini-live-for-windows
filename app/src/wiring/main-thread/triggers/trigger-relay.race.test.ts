import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeySource } from "@/entry/activation/protocol.ts";
import { createTriggerRelay } from "@/wiring/main-thread/triggers/trigger-relay.ts";

// Inside the 3.3 to 3.5 s the shell was measured to repeat a tap after
const REPEAT_DELAY_MILLISECONDS = 3400;
const SECOND_TAP_AT_MILLISECONDS = 2000;

function setup() {
  const clock = { at: 0 };
  const heard: KeyTrigger[] = [];
  const relay = createTriggerRelay({ now: () => clock.at });
  // The window's thread hears the key only once the pill is on the screen
  relay.up();
  relay.attach(trigger => heard.push(trigger));

  function press({ time, trigger }: { time: number; trigger: KeyTrigger }) {
    clock.at = time;
    relay.send({
      trigger,
      source: KeySource.FAST_PATH
    });
  }

  return {
    heard,
    press
  };
}

describe("a tap while the pill a hold asked for is on its way", () => {
  // Held, the key starts the app (`?state=HoldStart`), and letting go starts a copy that forwards HoldStop.
  // Nothing is on the screen for seconds, so the person taps as well
  it("does not put the pill away before it was ever seen", () => {
    const heard: KeyTrigger[] = [];
    const relay = createTriggerRelay();
    relay.attach(trigger => heard.push(trigger));
    relay.send({
      trigger: KeyTrigger.HOLD_START,
      source: KeySource.COLD_START
    });
    relay.send({
      trigger: KeyTrigger.HOLD_STOP,
      source: KeySource.FORWARDED
    });
    relay.send({
      trigger: KeyTrigger.TAP,
      source: KeySource.FORWARDED
    });
    assert.deepEqual(heard, [KeyTrigger.HOLD_START, KeyTrigger.HOLD_STOP]);
  });
});

describe("presses made before the shell has repeated the first", () => {
  it("drops the repeat of each of two quick taps", () => {
    const { heard, press } = setup();
    const tapTimes = [0, SECOND_TAP_AT_MILLISECONDS];
    const repeatTimes = tapTimes.map(time => time + REPEAT_DELAY_MILLISECONDS);
    for (const time of [...tapTimes, ...repeatTimes]) {
      press({
        time,
        trigger: KeyTrigger.TAP
      });
    }

    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP]);
  });

  it("hears the key held while a tap's repeat is due: a hold repeats no tap", () => {
    const { heard, press } = setup();
    press({
      time: 0,
      trigger: KeyTrigger.TAP
    });
    press({
      time: REPEAT_DELAY_MILLISECONDS,
      trigger: KeyTrigger.HOLD_START
    });
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.HOLD_START]);
  });
});
