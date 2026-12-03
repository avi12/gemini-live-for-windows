import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { createInstallation } from "./installation.ts";

const TICK_MS = 30;

describe("installation", () => {
  test("puts a replaced method back as it was, own or inherited", () => {
    class Media {
      play() {
        return "original";
      }
    }
    const instance = new Media();
    const installation = createInstallation();
    installation.replace({
      target: Media.prototype,
      key: "play",
      value: () => "patched"
    });
    installation.replace({
      target: instance,
      key: "play",
      value: () => "own patch"
    });
    assert.equal(instance.play(), "own patch");

    installation.dispose();
    assert.equal(instance.play(), "original");
    assert.equal(Object.hasOwn(instance, "play"), false);
  });

  test("removes a defined getter it added", () => {
    const target: { hidden?: boolean } = {};
    const installation = createInstallation();
    installation.define({
      target,
      key: "hidden",
      descriptor: {
        configurable: true,
        get: () => false
      }
    });
    assert.equal(target.hidden, false);
    installation.dispose();
    assert.equal("hidden" in target, false);
  });

  test("removes its listeners and stops its timers", async () => {
    const target = new EventTarget();
    const heard: string[] = [];
    let ticks = 0;
    const installation = createInstallation();
    installation.listen<Event>({
      target,
      type: "ping",
      listener: event => heard.push(event.type)
    });
    installation.repeat({
      milliseconds: 1,
      callback: () => ticks++
    });
    target.dispatchEvent(new Event("ping"));
    installation.dispose();
    const ticksAtDispose = ticks;
    target.dispatchEvent(new Event("ping"));
    await new Promise(resolve => setTimeout(resolve, TICK_MS));
    assert.deepEqual(heard, ["ping"]);
    assert.equal(ticks, ticksAtDispose);
  });

  test("undoes newest first, once, past an undo that throws", () => {
    const order: string[] = [];
    const installation = createInstallation();
    installation.onDispose(() => order.push("first"));
    installation.onDispose(() => {
      throw new Error("frozen");
    });
    installation.onDispose(() => order.push("last"));
    installation.dispose();
    installation.dispose();
    assert.deepEqual(order, ["last", "first"]);
    assert.equal(installation.isDisposed, true);
  });
});
