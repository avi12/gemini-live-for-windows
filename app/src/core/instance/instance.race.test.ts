import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";

import { claimInstance, forwardTrigger } from "./instance.ts";
import { KeyTrigger } from "./key-trigger.ts";

// As long as the app's main thread is busy, which once was as long as a copy waited before it gave up
const BUSY_MS = 1000;
// As long as an app on its way out still saves, here
const SAVING_MS = 100;

describe("a press the running app answers too late", () => {
  // What a second copy does (entrypoints/background.ts, then start-app.ts): hand the press over, and with no
  // answer start as the app, which finds the pipe taken and hands the press over again
  it("is heard once", async context => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const pipePath = String.raw`\\.\pipe\GeminiLive.Activate.race-${randomUUID()}`;
    const heard: KeyTrigger[] = [];
    const running = await claimInstance({
      pipePath,
      onTrigger(trigger) {
        heard.push(trigger);
        const isFirst = heard.length === 1;
        if (isFirst) {
          context.mock.timers.tick(BUSY_MS);
        }
      }
    });
    assert.ok(running.isPrimary);

    const isTaken = await forwardTrigger({
      pipePath,
      trigger: KeyTrigger.TAP
    });
    if (!isTaken) {
      await claimInstance({
        pipePath,
        trigger: KeyTrigger.TAP,
        onTrigger: noop
      });
    }

    await running.close();
    assert.deepEqual(heard, [KeyTrigger.TAP]);
  });
});

describe("a press made while the app is on its way out", () => {
  it("is left to the copy it started, which becomes the app", async () => {
    const pipePath = String.raw`\\.\pipe\GeminiLive.Activate.race-${randomUUID()}`;
    const heard: KeyTrigger[] = [];
    const running = await claimInstance({
      pipePath,
      onTrigger: trigger => heard.push(trigger)
    });
    assert.ok(running.isPrimary);
    running.leave();

    const claiming = claimInstance({
      pipePath,
      trigger: KeyTrigger.TAP,
      onTrigger: noop
    });
    await new Promise(resolve => setTimeout(resolve, SAVING_MS));
    await running.close();

    const copy = await claiming;
    assert.deepEqual(heard, [], "the app that leaves does not follow it");
    assert.ok(copy.isPrimary);
    await copy.close();
  });
});
