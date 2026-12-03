import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { describe, it } from "node:test";

import { SCENARIO_ORDER } from "#dev/mock/scenarios.ts";

import { auditResultsSchema } from "./audit-request.ts";

// The pill's real window, off the mock host, audited for accessibility in every scenario: a
// button or an input a screen reader cannot name, an unreachable control, low contrast. Skipped
// off Windows; it needs an ordinary desktop session (the window is a real WinUI one), and the
// window is parked off screen, never activated, so it cannot take the foreground.

const TIMEOUT_MILLISECONDS = 600_000;
const OUTPUT_LIMIT_BYTES = 16_000_000;
const IS_WINDOWS = process.platform === "win32";

describe("pill accessibility", { skip: !IS_WINDOWS }, () => {
  it("finds nothing to fix in any scenario", { timeout: TIMEOUT_MILLISECONDS }, () => {
    const run = spawnSync(process.execPath, [path.join(import.meta.dirname, "audit.ts")], {
      encoding: "utf8",
      env: {
        ...process.env,
        WINUI_SVELTE_BACKGROUND: "1"
      },
      maxBuffer: OUTPUT_LIMIT_BYTES,
      timeout: TIMEOUT_MILLISECONDS
    });
    const results = auditResultsSchema.parse(JSON.parse(run.stdout));
    assert.deepEqual(
      results.map(({ scenario }) => scenario),
      [...SCENARIO_ORDER]
    );
    assert.deepEqual(
      results.flatMap(({ scenario, findings }) => findings.map(({ ruleId }) => `${scenario}: ${ruleId}`)),
      []
    );
  });
});
