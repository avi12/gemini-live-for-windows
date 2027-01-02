import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { letGoOfAll } from "@/wiring/main-thread/let-go.ts";

describe("letting go of what the app holds", () => {
  it("goes on after a step that fails, and says which went wrong", () => {
    const events: string[] = [];
    letGoOfAll({
      steps: [
        () => events.push("first"),
        () => assert.fail("relay.leave is not a function"),
        () => events.push("last")
      ],
      log: message => events.push(message)
    });
    assert.deepEqual(events, ["first", "leaving: relay.leave is not a function", "last"]);
  });
});
