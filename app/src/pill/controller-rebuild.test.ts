import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { PillView } from "@gemini-live/protocol/view";

import { LiveEventKind } from "@/contracts/live-engine.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { createFakePill, settle } from "@/pill/testing/fake-pill.ts";

describe("a controller rebuilt by a dev hot swap", () => {
  it("carries the conversation in progress over", async () => {
    const pill = await started();
    const { engine } = pill;
    const before = pill.controller.view();
    const rebuilt = pill.rebuild();
    assert.equal(rebuilt.isRunning, true);
    assert.deepEqual(rebuilt.view(), before);
    assert.equal(pill.engines.length, 1);
    assert.equal(pill.engine, engine);
  });

  it("shows the old engine's events in the new controller's view", async () => {
    const pill = await started();
    const rebuilt = pill.rebuild();
    const seen: PillView[] = [];
    rebuilt.subscribe(view => seen.push(view));
    pill.engine.emit({
      kind: LiveEventKind.STATUS,
      status: "after the swap"
    });
    await settle();
    assert.equal(seen.at(-1)?.status, "after the swap");
  });

  it("lets go of the old controller's subscriptions and makes its own", () => {
    const pill = createFakePill();
    assert.equal(pill.listeners.displays.size, 1);
    assert.equal(pill.listeners.updates.size, 1);
    pill.rebuild();
    assert.equal(pill.listeners.displays.size, 1);
    assert.equal(pill.listeners.updates.size, 1);
  });
});
