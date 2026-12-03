import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";

import { BridgeKind, takeOverPage } from "./page_bridge.ts";

// A bare top window: the page the bridges run in, as far as taking it over goes
interface FakeWindow {
  top: unknown;
  glicBridgeInstalled?: boolean;
}

function freshWindow() {
  const page: FakeWindow = { top: undefined };
  page.top = page;
  Object.defineProperty(globalThis, "window", {
    configurable: true,
    value: page
  });
  return page;
}

describe("taking over the page", () => {
  beforeEach(() => {
    freshWindow();
  });

  test("the first bridge gets a fresh installation and nothing handed over", () => {
    const page = takeOverPage(BridgeKind.GLIC);
    assert.ok(page);
    assert.equal(page.handover, undefined);
    assert.equal(page.installation.isDisposed, false);
  });

  test("a newer bridge undoes the one before and gets what it handed over", () => {
    const first = takeOverPage(BridgeKind.GLIC);
    assert.ok(first);
    first.publish(() => ({ isSessionActive: true }));

    const second = takeOverPage(BridgeKind.GLIC);
    assert.ok(second);
    assert.equal(first.installation.isDisposed, true);
    assert.deepEqual(second.handover, { isSessionActive: true });
  });

  test("a bridge whose hand-over throws is still undone, and the next starts afresh", () => {
    const first = takeOverPage(BridgeKind.HOME);
    assert.ok(first);
    first.publish(() => {
      throw new Error("broken");
    });

    const second = takeOverPage(BridgeKind.HOME);
    assert.ok(second);
    assert.equal(first.installation.isDisposed, true);
    assert.equal(second.handover, undefined);
  });

  test("never runs in a frame, nor beside a bridge from before hot swapping", () => {
    const frame = freshWindow();
    frame.top = {};
    assert.equal(takeOverPage(BridgeKind.GLIC), undefined);

    const legacy = freshWindow();
    legacy.glicBridgeInstalled = true;
    assert.equal(takeOverPage(BridgeKind.GLIC), undefined);
  });
});
