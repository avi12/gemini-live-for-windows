import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createSentenceSplitter } from "@/anonymous/speech/sentences.ts";

describe("sentences of a reply", () => {
  it("gives a sentence once the next begins, with its place in the sound", () => {
    const splitter = createSentenceSplitter();
    assert.deepEqual(
      splitter.push({
        text: "Hello there",
        startMs: 0,
        endMs: 1000
      }),
      []
    );
    const [first] = splitter.push({
      text: ". Bye",
      startMs: 1000,
      endMs: 1500
    });
    assert.deepEqual(first, {
      text: "Hello there.",
      startMs: 0,
      endMs: 1200
    });
    assert.deepEqual(splitter.flush(), [
      {
        text: "Bye",
        startMs: 1200,
        endMs: 1500
      }
    ]);
    assert.deepEqual(splitter.flush(), []);
  });

  it("keeps a decimal whole, and splits Hebrew", () => {
    const splitter = createSentenceSplitter();
    const sentences = splitter.push({
      text: "זה 3.5 מטר. מה שלומך? טוב",
      startMs: 0,
      endMs: 1000
    });
    assert.deepEqual(
      sentences.map(({ text }) => text),
      ["זה 3.5 מטר.", "מה שלומך?"]
    );
  });
});
