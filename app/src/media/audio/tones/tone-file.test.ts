import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";

import { Tone } from "@/contracts/tone.ts";

import { toneFile } from "./tone-file.ts";

const NOT_FOUND = 404;
const OGG = "OggS and the rest";
const folders: string[] = [];

async function setup(answer: () => Response) {
  const dataDir = await fileSystem.mkdtemp(path.join(tmpdir(), "tones-"));
  folders.push(dataDir);
  const asked: string[] = [];
  return {
    asked,
    get: (tone: Tone) =>
      toneFile({
        tone,
        dataDir,
        request(url) {
          asked.push(url);
          return Promise.resolve(answer());
        }
      })
  };
}

describe("a tone's file", () => {
  after(async () => {
    for (const folder of folders) {
      await fileSystem.rm(folder, {
        recursive: true,
        force: true
      });
    }
  });

  it("is read from Google once, and from the disk after that", async () => {
    const { asked, get } = await setup(() => new Response(OGG));
    const first = await get(Tone.LISTENING);
    assert.equal(await get(Tone.LISTENING), first);
    assert.equal(await fileSystem.readFile(first, "utf8"), OGG);
    assert.equal(asked.length, 1);
    assert.notEqual(await get(Tone.STOPPED), first);
  });

  it("is not saved when the answer is no sound, and is asked for again", async () => {
    const answers = [new Response("", { status: NOT_FOUND }), new Response("<html>"), new Response(OGG)];
    const { asked, get } = await setup(() => answers.shift() ?? new Response(OGG));
    await assert.rejects(get(Tone.STOPPED));
    await assert.rejects(get(Tone.STOPPED));
    await get(Tone.STOPPED);
    assert.equal(answers.length, 0);
    assert.equal(new Set(asked).size, 1);
  });
});
