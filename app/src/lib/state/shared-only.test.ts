import assert from "node:assert/strict";
import { globSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";

// Keeps the order of things in one place. Every race this app had came from code that kept that order by
// itself, so a new machine or queue goes through lib/state (ARCHITECTURE.md, "State").

const SOURCE_ROOT = path.join(import.meta.dirname, "..", "..");

// let last = Promise.resolve(): the start of a queue of one's own
const OWN_QUEUE = /^\s*let \w+(?:: [^=]+)? = Promise\.resolve\(/mu;
// state = step(...): a machine of one's own
const OWN_MACHINE = /^\s*(?:let )?[\w.]+ = step\w*\(/mu;

const QUEUES = ["lib/state/queue.ts"];
const MACHINES = [
  "lib/state/machine.ts",
  // The session and the microphone share one turn with the card (lib/state/turn.ts)
  "pill/session/session-state.ts",
  // Only names the line a caption belongs to: nothing follows it, and nothing is waited for
  "anonymous/engine/anonymous-engine.ts"
];

function filesWith(pattern: RegExp) {
  return globSync("**/*.ts", { cwd: SOURCE_ROOT })
    .filter(file => !file.endsWith(".test.ts"))
    .filter(file => pattern.test(readFileSync(path.join(SOURCE_ROOT, file), "utf8")))
    .map(file => file.replaceAll("\\", "/"))
    .toSorted();
}

describe("the order of things", () => {
  it("is kept by createQueue wherever work is done one at a time", () => {
    assert.deepEqual(filesWith(OWN_QUEUE), QUEUES.toSorted());
  });

  it("is kept by createMachine or createTurn wherever an event changes a state", () => {
    assert.deepEqual(filesWith(OWN_MACHINE), MACHINES.toSorted());
  });
});
