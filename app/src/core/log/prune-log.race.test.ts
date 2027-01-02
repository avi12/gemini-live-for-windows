import assert from "node:assert/strict";
import fileSystem from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { pruneLog } from "@/core/log/prune-log.ts";

const LINE_BREAK = "\r\n";

test("keeps a line another thread writes while the log is pruned", context => {
  const dir = fileSystem.mkdtempSync(path.join(tmpdir(), "prune-race-"));
  const file = path.join(dir, "log.txt");
  const now = new Date(2026, 11, 21, 12, 0, 0);
  fileSystem.writeFileSync(file, `10:00:00.000 too old${LINE_BREAK}11:59:00.000 kept${LINE_BREAK}`);
  fileSystem.utimesSync(file, now, now);

  // The window's thread appends to the same file (write-log.ts) right after this thread has read it
  const read = fileSystem.readFileSync;
  const other = { hasWritten: false };
  context.mock.method(fileSystem, "readFileSync", (...args: Parameters<typeof read>) => {
    const text = read(...args);
    if (!other.hasWritten) {
      other.hasWritten = true;
      fileSystem.appendFileSync(file, `12:00:00.000 from the window's thread${LINE_BREAK}`);
    }

    return text;
  });
  syncBuiltinESMExports();
  context.after(() => {
    context.mock.restoreAll();
    syncBuiltinESMExports();
    fileSystem.rmSync(dir, {
      recursive: true,
      force: true
    });
  });

  pruneLog({
    dir,
    now
  });
  assert.ok(other.hasWritten);
  assert.match(read(file, "utf8"), /from the window's thread/u);
});
