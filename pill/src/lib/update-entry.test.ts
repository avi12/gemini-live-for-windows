import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { Glyph } from "@/ui/glyph/glyphs.ts";

import { describeUpdateEntry } from "./update-entry.ts";

describe("update entry", () => {
  it("offers a check when nothing is ready", () => {
    assert.deepEqual(
      describeUpdateEntry({
        readyVersion: null,
        isAutoUpdateOn: true
      }),
      {
        kind: PillActionKind.CHECK_FOR_UPDATES,
        text: "Check for updates",
        glyph: Glyph.SYNC
      }
    );
  });

  it("offers a restart into a ready version", () => {
    assert.deepEqual(
      describeUpdateEntry({
        readyVersion: "2.0.0",
        isAutoUpdateOn: false
      }),
      {
        kind: PillActionKind.UPDATE,
        text: "Restart to update to 2.0.0",
        glyph: Glyph.RESTART
      }
    );
  });
});
