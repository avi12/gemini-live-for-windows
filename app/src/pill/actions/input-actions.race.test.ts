import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";
import { settle } from "@/pill/testing/fake-pill.ts";

const FIRST_LINK = "https://example.com/first";
const SECOND_LINK = "https://example.com/second";

describe("two copies in a row", () => {
  it("leave the last one on the clipboard, though the first takes longer to get there", async () => {
    const deps = createFakeDeps({
      world: createFakeWorld({
        engineKind: EngineKind.ANONYMOUS,
        hasApiKey: false
      }),
      engines: [],
      calls: [],
      logs: [],
      listeners: createFakeListeners(),
      queue: {
        next: {}
      },
      isPackaged: true
    });
    // Each copy starts a PowerShell of its own, and the first one of the day is the slow one
    const isUp = {
      [FIRST_LINK]: Promise.withResolvers<void>(),
      [SECOND_LINK]: Promise.withResolvers<void>()
    };
    const clipboard = { text: "" };
    deps.copyText = async text => {
      await (text === FIRST_LINK ? isUp[FIRST_LINK] : isUp[SECOND_LINK]).promise;
      clipboard.text = text;
    };
    const controller = createPillController(deps);
    const copies = [FIRST_LINK, SECOND_LINK].map(text =>
      controller.apply({
        kind: PillActionKind.COPY_TEXT,
        text
      })
    );
    isUp[SECOND_LINK].resolve();
    await settle();
    isUp[FIRST_LINK].resolve();
    await Promise.all(copies);
    assert.equal(clipboard.text, SECOND_LINK);
  });
});
