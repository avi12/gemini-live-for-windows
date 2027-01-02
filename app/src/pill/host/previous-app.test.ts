import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createPreviousApp, SETTLE_MILLISECONDS } from "@/pill/host/previous-app.ts";

function setup() {
  const calls: string[] = [];
  const previousApp = createPreviousApp({
    window: {
      restorePreviousApp: () => calls.push("restore")
    },
    delay(milliseconds) {
      calls.push(`wait ${milliseconds}`);
      return Promise.resolve();
    }
  });
  return {
    previousApp,
    calls
  };
}

describe("the previous app", () => {
  it("asks the UI worker to restore it at once", () => {
    const { previousApp, calls } = setup();
    previousApp.restore();
    assert.deepEqual(calls, ["restore"]);
  });

  it("lets Windows finish handing the foreground over before it asks", async () => {
    const { previousApp, calls } = setup();
    await previousApp.settle({ isWanted: () => true });
    assert.deepEqual(calls, [`wait ${SETTLE_MILLISECONDS}`, "restore"]);
  });

  it("leaves the keyboard where it is when it is no longer wanted back by then", async () => {
    const { previousApp, calls } = setup();
    const settling = previousApp.settle({ isWanted: () => calls.length === 0 });
    await settling;
    assert.deepEqual(calls, [`wait ${SETTLE_MILLISECONDS}`]);
  });
});
