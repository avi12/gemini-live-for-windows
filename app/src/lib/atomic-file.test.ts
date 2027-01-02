import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import { allFilesSettled, fileSettled, removeFile, writeFileAtomic } from "@/lib/atomic-file.ts";

const FILE_NAME = "google-session.bin";
const OLDER = new Uint8Array([0, 255, 128, 10]);
const NEWER = new Uint8Array([7, 0, 200, 13, 10, 26]);

describe("a file that is replaced whole", () => {
  let dir = "";
  let filePath = "";
  beforeEach(async () => {
    dir = await fileSystem.mkdtemp(path.join(tmpdir(), "atomic-file-"));
    filePath = path.join(dir, FILE_NAME);
  });
  afterEach(async () => {
    await fileSystem.rm(dir, {
      recursive: true,
      force: true
    });
  });

  it("holds the bytes it was given", async () => {
    await writeFileAtomic({
      filePath,
      content: NEWER
    });
    assert.deepEqual(new Uint8Array(await fileSystem.readFile(filePath)), NEWER);
  });

  it("is as it was after a save that broke off half way, with nothing left beside it", async context => {
    await writeFileAtomic({
      filePath,
      content: OLDER
    });
    const write = fileSystem.writeFile;
    context.mock.method(fileSystem, "writeFile", async (target: string, content: Uint8Array) => {
      await write(target, content.subarray(0, 1));
      throw new Error("ENOSPC: no space left on device, write");
    });
    await assert.rejects(
      writeFileAtomic({
        filePath,
        content: NEWER
      }),
      /ENOSPC/u
    );
    assert.deepEqual(new Uint8Array(await fileSystem.readFile(filePath)), OLDER);
    assert.deepEqual(await fileSystem.readdir(dir), [FILE_NAME]);
  });

  it("stays away once deleted, though it was just being written", async () => {
    const writing = writeFileAtomic({
      filePath,
      content: OLDER
    });
    await removeFile(filePath);
    await writing;
    assert.deepEqual(await fileSystem.readdir(dir), []);
  });

  it("is deleted without complaint when it was never there", async () => {
    await removeFile(filePath);
    assert.deepEqual(await fileSystem.readdir(dir), []);
  });

  it("is settled for a reader once what was asked for before is done", async () => {
    void writeFileAtomic({
      filePath,
      content: OLDER
    });
    void removeFile(filePath);
    void writeFileAtomic({
      filePath,
      content: NEWER
    });
    await fileSettled(filePath);
    assert.deepEqual(new Uint8Array(await fileSystem.readFile(filePath)), NEWER);
  });

  it("holds the end of the process up for a save that the one before it sets off", async () => {
    const other = path.join(dir, "settings.json");
    async function saveBoth() {
      await writeFileAtomic({
        filePath,
        content: NEWER
      });
      await writeFileAtomic({
        filePath: other,
        content: "{}"
      });
    }

    void saveBoth();
    await allFilesSettled();
    assert.deepEqual(await fileSystem.readdir(dir), [FILE_NAME, "settings.json"]);
  });
});
