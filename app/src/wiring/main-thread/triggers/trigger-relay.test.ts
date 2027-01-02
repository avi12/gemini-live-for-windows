import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeySource } from "@/entry/activation/protocol.ts";
import {
  FORWARDED_ECHO_MILLISECONDS,
  REPEAT_ECHO_FROM_MILLISECONDS,
  REPEAT_ECHO_UNTIL_MILLISECONDS
} from "@/wiring/main-thread/triggers/press-state.ts";
import { createTriggerRelay } from "@/wiring/main-thread/triggers/trigger-relay.ts";

const ECHO_DELAY_MILLISECONDS = 3500;

function pressOf({ trigger, source }: { trigger: KeyTrigger; source: KeySource }) {
  return {
    trigger,
    source
  };
}

describe("the trigger relay", () => {
  it("hands over the presses that came before the target, in order", () => {
    const relay = createTriggerRelay();
    relay.send(
      pressOf({
        trigger: KeyTrigger.HOLD_START,
        source: KeySource.FAST_PATH
      })
    );
    relay.send(
      pressOf({
        trigger: KeyTrigger.HOLD_STOP,
        source: KeySource.FAST_PATH
      })
    );
    const heard: KeyTrigger[] = [];
    relay.attach(trigger => heard.push(trigger));
    assert.deepEqual(heard, [KeyTrigger.HOLD_START, KeyTrigger.HOLD_STOP]);
  });

  it("passes later presses straight through", () => {
    const relay = createTriggerRelay();
    const heard: KeyTrigger[] = [];
    relay.attach(trigger => heard.push(trigger));
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.COLD_START
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });

  it("hands each waiting press over once", () => {
    const relay = createTriggerRelay();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.COLD_START
      })
    );
    relay.attach(() => undefined);
    const heard: KeyTrigger[] = [];
    relay.attach(trigger => heard.push(trigger));
    assert.deepEqual(heard, []);
  });
});

const FORWARDED_TAP = pressOf({
  trigger: KeyTrigger.TAP,
  source: KeySource.FORWARDED
});
const COLD_START_TAP = pressOf({
  trigger: KeyTrigger.TAP,
  source: KeySource.COLD_START
});

describe("presses while the app starts", () => {
  function setup() {
    const heard: KeyTrigger[] = [];
    const relay = createTriggerRelay();
    return {
      relay,
      heard,
      attach: () => relay.attach(trigger => heard.push(trigger))
    };
  }

  it("counts a tap made before the app was ready together with the one that started it", () => {
    const { relay, heard, attach } = setup();
    relay.send(FORWARDED_TAP);
    attach();
    relay.send(COLD_START_TAP);
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });

  it("counts taps once until the pill is up, and every one from there on", () => {
    const { relay, heard, attach } = setup();
    attach();
    relay.send(COLD_START_TAP);
    relay.send(FORWARDED_TAP);
    relay.send(FORWARDED_TAP);
    assert.deepEqual(heard, [KeyTrigger.TAP]);

    relay.up();
    relay.send(FORWARDED_TAP);
    relay.send(FORWARDED_TAP);
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP, KeyTrigger.TAP]);
  });

  it("passes the first tap on after a start nobody asked for, also once the pill is up", () => {
    const { relay, heard, attach } = setup();
    attach();
    relay.up();
    relay.send(FORWARDED_TAP);
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });

  it("leaves holding the key as it is", () => {
    const { relay, heard, attach } = setup();
    attach();
    for (const trigger of [KeyTrigger.HOLD_START, KeyTrigger.HOLD_STOP]) {
      relay.send(
        pressOf({
          trigger,
          source: KeySource.FORWARDED
        })
      );
    }

    assert.deepEqual(heard, [KeyTrigger.HOLD_START, KeyTrigger.HOLD_STOP]);
  });
});

describe("the shell's echo of a fast-path press", () => {
  function setup() {
    const clock = { at: 0 };
    const logged: string[] = [];
    const relay = createTriggerRelay({
      now: () => clock.at,
      log: message => logged.push(message)
    });
    relay.up();
    const heard: KeyTrigger[] = [];
    relay.attach(trigger => heard.push(trigger));
    return {
      clock,
      relay,
      heard,
      logged
    };
  }

  it("is dropped when a forwarded press follows a fast-path one", () => {
    const { clock, relay, heard, logged } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    clock.at = ECHO_DELAY_MILLISECONDS;
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FORWARDED
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP]);
    assert.equal(logged.filter(message => message.includes("dropped")).length, 1);
  });

  it("is a real press once the window has passed", () => {
    const { clock, relay, heard } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    clock.at = FORWARDED_ECHO_MILLISECONDS;
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FORWARDED
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP]);
  });

  it("never drops a forwarded press when no fast-path one came first", () => {
    const { relay, heard } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FORWARDED
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });

  it("is dropped when the shell repeats the fast-path tap itself", () => {
    const { clock, relay, heard } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    clock.at = ECHO_DELAY_MILLISECONDS;
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });

  it("keeps a quick second fast-path press", () => {
    const { clock, relay, heard } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    clock.at = REPEAT_ECHO_FROM_MILLISECONDS - 1;
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP]);
  });

  it("keeps a fast-path press after the repeat band", () => {
    const { clock, relay, heard } = setup();
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    clock.at = REPEAT_ECHO_UNTIL_MILLISECONDS;
    relay.send(
      pressOf({
        trigger: KeyTrigger.TAP,
        source: KeySource.FAST_PATH
      })
    );
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP]);
  });
});
