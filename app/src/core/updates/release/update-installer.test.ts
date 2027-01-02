import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fileSystem from "node:fs/promises";
import operatingSystem from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";

import type { AppRelease } from "@/core/updates/app-release.ts";

import { downloadRelease } from "./update-installer.ts";

const HTTP_ERROR = 500;
const PACKAGE = Buffer.from("pretend this is an msix");

function releaseFor(bytes: Buffer) {
  const release: AppRelease = {
    version: "0.2.0.0",
    msixUrl: "https://example.com/GeminiLive-0.2.0.msix",
    sha256: createHash("sha256").update(bytes).digest("hex").toUpperCase()
  };
  return release;
}

function serving(bytes: Buffer) {
  let count = 0;
  async function fetchPackage() {
    count += 1;
    return new Response(new Uint8Array(bytes));
  }
  return {
    fetchPackage,
    count: () => count
  };
}

describe("downloadRelease", () => {
  let folder = "";
  beforeEach(async () => {
    folder = await fileSystem.mkdtemp(path.join(operatingSystem.tmpdir(), "gl-update-"));
  });
  afterEach(async () => {
    await fileSystem.rm(folder, {
      recursive: true,
      force: true
    });
  });

  it("streams the package to disk and verifies it", async () => {
    const { fetchPackage } = serving(PACKAGE);
    const filePath = await downloadRelease({
      release: releaseFor(PACKAGE),
      folder,
      fetchPackage
    });
    assert.equal(filePath, path.join(folder, "GeminiLive-0.2.0.0.msix"));
    assert.deepEqual(await fileSystem.readFile(String(filePath)), PACKAGE);
  });

  it("deletes a download that fails its hash", async () => {
    const { fetchPackage } = serving(Buffer.from("tampered"));
    const filePath = await downloadRelease({
      release: releaseFor(PACKAGE),
      folder,
      fetchPackage
    });
    assert.equal(filePath, undefined);
    assert.deepEqual(await fileSystem.readdir(folder), []);
  });

  it("reuses a copy that already matches", async () => {
    const { fetchPackage, count } = serving(PACKAGE);
    const release = releaseFor(PACKAGE);
    await downloadRelease({
      release,
      folder,
      fetchPackage
    });
    await downloadRelease({
      release,
      folder,
      fetchPackage
    });
    assert.equal(count(), 1);
  });

  it("downloads again over a damaged copy", async () => {
    const release = releaseFor(PACKAGE);
    await fileSystem.writeFile(path.join(folder, "GeminiLive-0.2.0.0.msix"), "damaged");
    const { fetchPackage, count } = serving(PACKAGE);
    assert.ok(
      await downloadRelease({
        release,
        folder,
        fetchPackage
      })
    );
    assert.equal(count(), 1);
  });

  it("stops at the next piece once it may not go on, and leaves the older package as it was", async () => {
    const filePath = path.join(folder, "GeminiLive-0.2.0.0.msix");
    await fileSystem.writeFile(filePath, "the package published before");
    const { fetchPackage } = serving(PACKAGE);
    await assert.rejects(
      downloadRelease({
        release: releaseFor(PACKAGE),
        folder,
        fetchPackage,
        throwIfStopped() {
          throw new Error("turned off");
        }
      }),
      /turned off/u
    );
    assert.deepEqual(await fileSystem.readdir(folder), [path.basename(filePath)]);
    assert.equal(await fileSystem.readFile(filePath, "utf8"), "the package published before");
  });

  it("rejects when the server refuses", async () => {
    async function fetchPackage() {
      return new Response("no", { status: HTTP_ERROR });
    }

    await assert.rejects(
      downloadRelease({
        release: releaseFor(PACKAGE),
        folder,
        fetchPackage
      })
    );
  });
});
