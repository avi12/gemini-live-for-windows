import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createQueue } from "@/lib/state/queue.ts";

describe("a queue of work", () => {
  it("starts nothing before what was asked for earlier is done", async () => {
    const queue = createQueue();
    const first = Promise.withResolvers<void>();
    const done: string[] = [];
    const slow = queue.run(async () => {
      await first.promise;
      done.push("slow");
    });
    const quick = queue.run(() => {
      done.push("quick");
    });
    first.resolve();
    await Promise.all([slow, quick]);
    assert.deepEqual(done, ["slow", "quick"]);
  });

  it("goes on after work that fails, which only its own asker hears of", async () => {
    const queue = createQueue();
    const failing = queue.run(() => Promise.reject(new Error("The disk is full")));
    const next = queue.run(() => "saved");
    await assert.rejects(failing, /disk/);
    assert.equal(await next, "saved");
    await queue.idle;
  });

  it("is idle once all that was asked for so far is done", async () => {
    const queue = createQueue();
    let isDone = false;
    const ending = Promise.withResolvers<void>();
    void queue.run(async () => {
      await ending.promise;
      isDone = true;
    });
    const { idle } = queue;
    ending.resolve();
    await idle;
    assert.equal(isDone, true);
  });
});
