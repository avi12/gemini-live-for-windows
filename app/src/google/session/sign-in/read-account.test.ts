import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { parseAccountButton } from "./read-account.ts";

describe("parseAccountButton", () => {
  it("reads the name and picture from the account button", () => {
    assert.deepEqual(
      parseAccountButton({
        label: "Google Account: Avi Example\n(avi@example.com)",
        picture: "https://lh3.googleusercontent.com/avi"
      }),
      {
        name: "Avi Example",
        pictureUri: "https://lh3.googleusercontent.com/avi"
      }
    );
  });

  it("has no picture when the button showed none", () => {
    assert.deepEqual(
      parseAccountButton({
        label: "Google Account: Avi Example (avi@example.com)",
        picture: null
      }),
      {
        name: "Avi Example",
        pictureUri: null
      }
    );
  });

  it("is null when the page had no button, or it named nobody", () => {
    assert.equal(parseAccountButton(null), null);
    assert.equal(
      parseAccountButton({
        label: "Google Account: (avi@example.com)",
        picture: null
      }),
      null
    );
  });
});
