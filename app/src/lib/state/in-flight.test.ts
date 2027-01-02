import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createInFlight } from "@/lib/state/in-flight.ts";

// Every run of the work, ended by hand
function setup() {
  const runs: PromiseWithResolvers<string>[] = [];
  const inFlight = createInFlight(() => {
    const run = Promise.withResolvers<string>();
    runs.push(run);
    return run.promise;
  });
  return {
    runs,
    inFlight
  };
}

describe("work in flight", () => {
  it("is shared by everyone who asks before it ends, and done anew after", async () => {
    const { runs, inFlight } = setup();
    const first = inFlight.ask();
    const second = inFlight.ask();
    assert.equal(runs.length, 1);

    runs[0]?.resolve("tokens");
    assert.deepEqual(await Promise.all([first, second]), ["tokens", "tokens"]);

    void inFlight.ask();
    assert.equal(runs.length, 2);
  });

  it("is done anew for whoever asks again the moment it ends, well or not", async () => {
    const { runs, inFlight } = setup();
    const asked = inFlight.ask();
    runs[0]?.resolve("old");
    await asked;
    const failing = inFlight.ask();
    assert.equal(runs.length, 2);

    runs[1]?.reject(new Error("No network"));
    try {
      await failing;
    } catch {
      void inFlight.ask();
    }

    assert.equal(runs.length, 3);
  });

  it("is done anew after it failed", async () => {
    const { runs, inFlight } = setup();
    const failing = inFlight.ask();
    runs[0]?.reject(new Error("No network"));
    await assert.rejects(failing, /network/);

    void inFlight.ask();
    assert.equal(runs.length, 2);
  });

  it("does not take the end of forgotten work for the end of the newer", async () => {
    const { runs, inFlight } = setup();
    const older = inFlight.ask();
    inFlight.forget();
    const newer = inFlight.ask();
    runs[0]?.resolve("old");
    assert.equal(await older, "old");

    assert.equal(inFlight.ask(), newer);
    assert.equal(runs.length, 2);
  });
});
