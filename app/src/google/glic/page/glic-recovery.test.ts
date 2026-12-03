import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { PageError } from "@/google/protocols/glic.ts";

import { pageErrorOf } from "./glic-recovery.ts";

describe("page errors", () => {
  test("a page error code is recognized, anything else is a message", () => {
    assert.equal(pageErrorOf("live-broke"), PageError.LIVE_BROKE);
    assert.equal(pageErrorOf("Gemini page did not start"), undefined);
  });
});
