import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { describe, it, mock } from "node:test";

import { writeFileAtomic } from "@/lib/atomic-file.ts";

const FILE_PATH = "voices.json";
const OLDER = "the older and longer one";
const NEWER = "the newer one";

// A disk in memory that takes its steps as Windows does: a write empties the file as it opens it and fills
// it a moment later, over what another write has put there; a rename moves the file it found
function fakeDisk() {
  const files = new Map<string, { text: string }>();
  mock.method(fileSystem, "mkdir", () => Promise.resolve(undefined));
  mock.method(fileSystem, "writeFile", async (filePath: string, content: string) => {
    const file = files.get(filePath) ?? { text: "" };
    file.text = "";
    files.set(filePath, file);
    await Promise.resolve();
    file.text = content + file.text.slice(content.length);
  });
  mock.method(fileSystem, "rename", async (from: string, to: string) => {
    const file = files.get(from);
    if (!file) {
      throw new Error(`ENOENT: no such file or directory, rename '${from}'`);
    }

    await Promise.resolve();
    files.delete(from);
    files.set(to, file);
  });
  return files;
}

describe("two writes of one file at the same time", () => {
  it("leave the newer one, whole", async context => {
    context.after(() => mock.restoreAll());
    const files = fakeDisk();
    // The voice card closed and opened again while Google is asked for an outdated list: two answers to save
    await Promise.all(
      [OLDER, NEWER].map(content =>
        writeFileAtomic({
          filePath: FILE_PATH,
          content
        })
      )
    );
    assert.equal(files.get(FILE_PATH)?.text, NEWER);
  });
});
