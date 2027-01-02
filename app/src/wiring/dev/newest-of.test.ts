import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { newestOf } from "./newest-of.ts";

interface Part {
  readonly name: string;
  readonly isInUse: () => boolean;
}

const MADE: Part = {
  name: "new",
  isInUse: () => false
};

// A part made before the code it runs by now, which asks for something the part was made without
const TOO_OLD: Part = {
  name: "old",
  isInUse: () => assert.fail("Cannot read properties of undefined (reading 'state')")
};

function replace({ current, make = () => MADE }: { current: Part; make?: () => Part }) {
  const notes: string[] = [];
  const part = newestOf({
    current,
    isInUse: ({ isInUse }) => isInUse(),
    make,
    note: message => notes.push(message)
  });
  return {
    name: part.name,
    notes
  };
}

describe("a part that a dev swap makes again", () => {
  it("is made again while nobody uses it", () => {
    const current = {
      name: "old",
      isInUse: () => false
    };
    assert.equal(replace({ current }).name, "new");
  });

  it("stays as it is while it is in use", () => {
    const current = {
      name: "old",
      isInUse: () => true
    };
    assert.equal(replace({ current }).name, "old");
  });

  it("is made again when it is too old to say", () => {
    assert.equal(replace({ current: TOO_OLD }).name, "new");
  });

  it("stays, and says why, when a file was saved half way", () => {
    const { name, notes } = replace({
      current: {
        name: "old",
        isInUse: () => false
      },
      make() {
        throw new Error("half way");
      }
    });
    assert.equal(name, "old");
    assert.deepEqual(notes, ["half way"]);
  });
});
