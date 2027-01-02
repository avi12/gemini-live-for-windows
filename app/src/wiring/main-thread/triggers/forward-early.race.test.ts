import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { describe, it } from "node:test";
import type { TestContext } from "node:test";

import { claimInstance, isInstanceRunning } from "@/core/instance/instance.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { RECOVERED_ARGUMENT, STARTUP_TASK_ACTIVATION_KIND } from "@/entry/activation/activation.ts";
import { KeySource } from "@/entry/activation/protocol.ts";
import { forwardToRunningApp } from "@/wiring/main-thread/triggers/forward-early.ts";
import { createTriggerRelay } from "@/wiring/main-thread/triggers/trigger-relay.ts";

function uniquePipe() {
  return String.raw`\\.\pipe\GeminiLive.Activate.race-${randomUUID()}`;
}

const COPY = ["GeminiLive.exe", "main.js"];

// The app is up, as somebody pressed the key, and then a copy of it is started
async function startCopy({ context, copy }: { context: TestContext; copy: Parameters<typeof forwardToRunningApp>[0] }) {
  const pipePath = uniquePipe();
  const connect = net.connect;
  // Every connection goes to this test's own pipe: the app really running must hear nothing
  context.mock.method(net, "connect", () => connect(pipePath));

  const heard: KeyTrigger[] = [];
  const relay = createTriggerRelay();
  const claim = await claimInstance({
    pipePath,
    onTrigger: trigger =>
      relay.send({
        trigger,
        source: KeySource.FORWARDED
      })
  });
  assert.ok(claim.isPrimary);
  relay.attach(trigger => heard.push(trigger));
  relay.send({
    trigger: KeyTrigger.TAP,
    source: KeySource.COLD_START
  });
  relay.up();

  const isRedirected = await isInstanceRunning({ pipePath: uniquePipe() });
  assert.ok(isRedirected, "the pipe of the app really running would be used");
  const isHandedOver = await forwardToRunningApp(copy);
  await claim.close();
  return {
    heard,
    isHandedOver
  };
}

describe("a copy that only brings the app back up", () => {
  // After a crash Windows starts the app again some seconds later, and so does the app itself a second after
  // its window died. Somebody who pressed the key meanwhile has the app running by then
  it("is no press of the key for the app that is already up", async context => {
    const { heard, isHandedOver } = await startCopy({
      context,
      copy: {
        argv: [...COPY, RECOVERED_ARGUMENT]
      }
    });
    assert.deepEqual(heard, [KeyTrigger.TAP]);
    assert.equal(isHandedOver, true);
  });
});

describe("a copy started with no argument while the app is up", () => {
  // Windows runs the sign-in task well after the desktop shows, so the key may have been pressed before
  it("is no press of the key when the sign-in task started it", async context => {
    const { heard, isHandedOver } = await startCopy({
      context,
      copy: {
        argv: COPY,
        readKind: () => Promise.resolve(STARTUP_TASK_ACTIVATION_KIND)
      }
    });
    assert.deepEqual(heard, [KeyTrigger.TAP]);
    assert.equal(isHandedOver, true);
  });

  it("is a press when a person started it", async context => {
    const { heard } = await startCopy({
      context,
      copy: {
        argv: COPY,
        readKind: () => Promise.resolve(undefined)
      }
    });
    assert.deepEqual(heard, [KeyTrigger.TAP, KeyTrigger.TAP]);
  });
});
