import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { afterEach, beforeEach, describe, it, mock } from "node:test";
import { setImmediate } from "node:timers/promises";

import { writeFileAtomic } from "@/lib/atomic-file.ts";
import { untilSaved } from "@/wiring/main-thread/until-saved.ts";

const MINUTE_MS = 60_000;

// A choice being saved while the person quits, on a disk that is done with it once `written` resolves
function quitWhileSaving() {
  const written = Promise.withResolvers<void>();
  mock.method(fileSystem, "mkdir", () => Promise.resolve(undefined));
  mock.method(fileSystem, "writeFile", () => Promise.resolve());
  mock.method(fileSystem, "rename", () => written.promise);
  const saving = writeFileAtomic({
    filePath: "settings.json",
    content: "{}"
  });
  const events: string[] = [];
  async function quit() {
    await untilSaved();
    events.push("ended");
  }

  return {
    written,
    saving,
    events,
    quitting: quit()
  };
}

describe("quitting while a choice is being saved", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => {
    mock.timers.reset();
    mock.restoreAll();
  });

  it("ends the app only once the choice is on the disk", async () => {
    const { written, events, quitting } = quitWhileSaving();
    await setImmediate();
    assert.deepEqual(events, []);
    written.resolve();
    await quitting;
    assert.deepEqual(events, ["ended"]);
  });

  it("ends the app all the same when the disk hangs", async () => {
    const { written, saving, events, quitting } = quitWhileSaving();
    await setImmediate();
    assert.deepEqual(events, []);
    mock.timers.tick(MINUTE_MS);
    await quitting;
    written.resolve();
    await saving;
  });
});
