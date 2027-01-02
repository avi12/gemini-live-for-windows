import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createDownlinkParser } from "@/anonymous/session/downlink-frames.ts";
import { frameDownlink } from "@/anonymous/session/fakes.ts";

describe("downlink parser", () => {
  it("returns several chunks of one read", () => {
    const parser = createDownlinkParser();
    const arrays = parser.push(frameDownlink([[1, ["noop"]]]) + frameDownlink([[2, ["x"]]]));
    assert.deepEqual(arrays, [
      {
        id: 1,
        payload: ["noop"]
      },
      {
        id: 2,
        payload: ["x"]
      }
    ]);
  });

  it("waits for the rest of a chunk, even a split length", () => {
    const parser = createDownlinkParser();
    const text = frameDownlink([[7, ["ünï"]]]);
    assert.deepEqual(parser.push(text.slice(0, 1)), []);
    assert.deepEqual(parser.push(text.slice(1, 10)), []);
    assert.deepEqual(parser.push(text.slice(10)), [
      {
        id: 7,
        payload: ["ünï"]
      }
    ]);
  });

  it("rejects a length that is not a number", () => {
    assert.throws(() => createDownlinkParser().push("abc\n[]"), SyntaxError);
  });
});
