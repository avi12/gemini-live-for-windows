import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";

import { pruneLog } from "./prune-log.ts";

function setup(lines: string[]) {
  const dir = mkdtempSync(path.join(tmpdir(), "prune-"));
  const file = path.join(dir, "log.txt");
  writeFileSync(file, lines.join("\r\n"));
  return {
    dir,
    file
  };
}

test("keeps the past hour, even across midnight, and the unstamped rest of a kept line", () => {
  const { dir, file } = setup([
    "22:00:00.000 too old",
    "23:30:00.000 kept, before midnight",
    "  its rest",
    "00:10:00.000 kept"
  ]);
  const now = new Date(2026, 11, 21, 0, 20, 0);
  utimesSync(file, now, now);
  assert.equal(
    pruneLog({
      dir,
      now
    }),
    true
  );
  assert.equal(readFileSync(file, "utf8"), "23:30:00.000 kept, before midnight\r\n  its rest\r\n00:10:00.000 kept");
  rmSync(dir, {
    recursive: true,
    force: true
  });
});

test("drops a log nothing has written to for an hour", () => {
  const { dir, file } = setup(["00:10:00.000 from some day"]);
  const now = new Date(2026, 11, 21, 0, 20, 0);
  const longAgo = new Date(2026, 11, 19, 0, 10, 0);
  utimesSync(file, longAgo, longAgo);
  assert.equal(
    pruneLog({
      dir,
      now
    }),
    true
  );
  assert.equal(readFileSync(file, "utf8"), "");
  rmSync(dir, {
    recursive: true,
    force: true
  });
});
