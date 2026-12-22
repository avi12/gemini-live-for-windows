import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { clearLogAfterUpdate } from "./clear-after-update.ts";

test("clears the log once for each new version, and never without one", () => {
  const dir = mkdtempSync(path.join(tmpdir(), "log-"));
  const log = path.join(dir, "log.txt");
  function launch(version: string | undefined) {
    writeFileSync(log, "old line");
    const isCleared = clearLogAfterUpdate({
      version,
      dir
    });
    return isCleared && !existsSync(log);
  }

  assert.equal(launch("1.0.0"), true);
  assert.equal(launch("1.0.0"), false);
  assert.equal(launch(undefined), false);
  assert.equal(launch("1.0.1"), true);
  rmSync(dir, {
    recursive: true,
    force: true
  });
});
