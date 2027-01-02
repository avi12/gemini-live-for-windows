import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillView } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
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

  it("leaves what follows from the older one's changes to the newer one", async () => {
    const pill = await started();
    const carried = pill.controller.handOver();
    let followed = 0;
    carried.follow(() => {
      followed += 1;
    });
    await pill.controller.apply({
      kind: PillActionKind.SET_ENGINE,
      engine: EngineKind.API_KEY
    });
    await settle();
    assert.ok(followed > 0);
    assert.equal(pill.engines.length, 1);

    carried.takeBack();
    await pill.controller.apply({ kind: PillActionKind.CLOSE_VOICES });
    await settle();
    assert.equal(pill.engine.engine.kind, EngineKind.API_KEY);
    assert.equal(pill.controller.view()?.status, LiveStatus.LISTENING);
  });

  it("fills in what the state of older code lacks, what is read from the rest of it included", async () => {
    const pill = await started();
    const { state } = pill.controller.handOver();
    const before = pill.controller.view();
    const older: { -readonly [Key in keyof typeof state]?: (typeof state)[Key] } = state;
    delete older.conversation;
    delete older.conversationGone;
    delete older.cameraProblem;

    const rebuilt = pill.rebuild();
    assert.equal(state.conversation, pill.engine.engine);
    assert.deepEqual(rebuilt.view(), before);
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
