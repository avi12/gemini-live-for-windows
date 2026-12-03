import assert from "node:assert/strict";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { describe, test } from "node:test";

import { InstanceVerdict } from "@gemini-live/protocol/link";

import { createClaimFile, createExtensionClaims, createMemoryClaims, judgeInstance } from "./extension-claims.ts";

const EARLIER = 1000;
const LATER = 2000;
const claim = {
  id: "chrome",
  claimedAt: EARLIER
};
const log = {
  write: () => undefined
};

describe("judging an install", () => {
  test("the first claim takes over", () => {
    assert.deepEqual(
      judgeInstance({
        stored: undefined,
        announced: claim
      }),
      {
        verdict: InstanceVerdict.SERVE,
        claim,
        isTakingOver: true
      }
    );
  });

  test("a newer claim from another browser takes over", () => {
    const judged = judgeInstance({
      stored: claim,
      announced: {
        id: "edge",
        claimedAt: LATER
      }
    });
    assert.equal(judged.verdict, InstanceVerdict.SERVE);
    assert.equal(judged.isTakingOver, true);
    assert.deepEqual(judged.claim, {
      id: "edge",
      claimedAt: LATER
    });
  });

  test("another browser without a newer claim is retired, even one re-enabled by hand", () => {
    for (const claimedAt of [null, EARLIER - 1]) {
      const judged = judgeInstance({
        stored: claim,
        announced: {
          id: "edge",
          claimedAt
        }
      });
      assert.equal(judged.verdict, InstanceVerdict.RETIRE);
      assert.equal(judged.isTakingOver, false);
    }
  });

  test("the claiming browser keeps serving, and without any claim nobody is retired", () => {
    assert.equal(
      judgeInstance({
        stored: claim,
        announced: claim
      }).verdict,
      InstanceVerdict.SERVE
    );
    assert.equal(
      judgeInstance({
        stored: undefined,
        announced: {
          id: "edge",
          claimedAt: null
        }
      }).verdict,
      InstanceVerdict.SERVE
    );
  });
});

describe("the remembered claim", () => {
  test("a claim is kept and judges later installs", async () => {
    const claims = createExtensionClaims({ store: createMemoryClaims() });
    await claims.judge(claim);
    const later = await claims.judge({
      id: "edge",
      claimedAt: null
    });
    assert.equal(later.verdict, InstanceVerdict.RETIRE);
  });

  test("survives a restart in its file", async () => {
    const folder = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "claims-"));
    try {
      const filePath = path.join(folder, "extension-claim.json");
      await createExtensionClaims({
        store: createClaimFile({
          filePath,
          log
        })
      }).judge(claim);
      const reopened = createClaimFile({
        filePath,
        log
      });
      assert.deepEqual(await reopened.load(), claim);
    } finally {
      await fileSystem.rm(folder, {
        recursive: true,
        force: true
      });
    }
  });

  test("a missing or malformed file is no claim", async () => {
    const folder = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "claims-"));
    try {
      const filePath = path.join(folder, "extension-claim.json");
      const store = createClaimFile({
        filePath,
        log
      });
      assert.equal(await store.load(), undefined);
      await fileSystem.writeFile(filePath, "{ not json");
      assert.equal(await store.load(), undefined);
    } finally {
      await fileSystem.rm(folder, {
        recursive: true,
        force: true
      });
    }
  });
});
