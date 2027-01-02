import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { describe, it, mock } from "node:test";

import { EngineKind } from "@/contracts/live-engine.ts";
import { defaultSettingsFile } from "@/core/settings/settings-file.ts";
import { noop } from "@/lib/noop.ts";
import { createSettingsPort } from "@/pill/host/settings-port.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

// Takes what would be written to the disk, so the app's own settings are never touched
function catchWrites() {
  const written: string[] = [];
  mock.method(fileSystem, "mkdir", () => Promise.resolve(undefined));
  mock.method(fileSystem, "rename", () => Promise.resolve());
  mock.method(fileSystem, "writeFile", (_filePath: string, content: string) => {
    written.push(content);
    return Promise.resolve();
  });
  return written;
}

describe("the engine just chosen", () => {
  it("is on the disk before the voices that follow it are fetched, as quitting waits only for a save", async context => {
    context.after(() => mock.restoreAll());
    const written = catchWrites();
    const { settings } = defaultSettingsFile();
    settings.engine = EngineKind.GOOGLE;
    // Off the account, its voice is looked for on the public list, which may have to come from Google
    const voices = Promise.withResolvers<void>();
    const port = createSettingsPort({
      settings,
      onEngineChosen: () => voices.promise,
      log: noop
    });
    const choosing = port.setEngine(EngineKind.ANONYMOUS);
    await settle();
    const savedByThen = written.at(-1) ?? "{}";
    voices.resolve();
    await choosing;
    assert.match(savedByThen, /"Engine": "Anonymous"/u);
  });
});
