import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { runPowerShell } from "@/lib/windows/windows-commands.ts";

const SHORT_LIMIT_MS = 300;

describe("a PowerShell script that hangs", () => {
  it("is ended once its time is up, so that whoever waits for it goes on", async () => {
    await assert.rejects(
      runPowerShell({
        script: "Start-Sleep -Seconds 60",
        env: {},
        limitMs: SHORT_LIMIT_MS
      }),
      { killed: true }
    );
  });
});
