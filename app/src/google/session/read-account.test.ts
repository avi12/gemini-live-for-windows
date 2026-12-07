import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAccountList } from "./read-account.ts";

describe("parseAccountList", () => {
  it("reads the name and picture of the default account", () => {
    const text = JSON.stringify([
      "gaia.l.a.multi",
      3,
      [
        ["gaia.l.a", 1, "Other Person", "other@example.com", "https://lh3.googleusercontent.com/other", 0],
        ["gaia.l.a", 1, "Avi Example", "avi@example.com", "https://lh3.googleusercontent.com/avi", 1]
      ]
    ]);
    assert.deepEqual(parseAccountList(text), {
      name: "Avi Example",
      pictureUri: "https://lh3.googleusercontent.com/avi"
    });
  });

  it("has no picture when Google gave none", () => {
    const text = JSON.stringify(["gaia.l.a.multi", 3, [["gaia.l.a", 1, "Avi Example", "avi@example.com", "", 1]]]);
    assert.deepEqual(parseAccountList(text), {
      name: "Avi Example",
      pictureUri: null
    });
  });

  it("is null for text that is not the list", () => {
    assert.equal(parseAccountList("<html>"), null);
    assert.equal(parseAccountList(JSON.stringify(["gaia.l.a.multi", 3, []])), null);
  });
});
