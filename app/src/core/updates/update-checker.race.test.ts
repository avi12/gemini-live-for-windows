import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";

import type { AppRelease } from "./app-release.ts";
import { downloadRelease } from "./release/update-installer.ts";
import { createUpdateChecker, UpdateCheck } from "./update-checker.ts";

const INSTALLED = "0.1.0.0";
const VERSION = "0.2.0.0";
// Far more turns of the event loop than a started download takes to open its file
const TURNS_LIMIT = 10_000;

function sha256Of(bytes: Uint8Array | string) {
  return createHash("sha256").update(bytes).digest("hex");
}

function releaseOf(content: string) {
  const release: AppRelease = {
    version: VERSION,
    msixUrl: "https://example.com/a.msix",
    sha256: sha256Of(content)
  };
  return release;
}

async function until(condition: () => boolean) {
  for (let turnIndex = 0; turnIndex < TURNS_LIMIT && !condition(); turnIndex++) {
    await new Promise(resolve => {
      setImmediate(resolve);
    });
  }
}

describe("updates turned off while a check is under way", () => {
  it("makes no further connection: nothing is downloaded", async () => {
    const lookup = Promise.withResolvers<AppRelease>();
    const setting = { isOn: true };
    const downloads: AppRelease[] = [];
    const checker = createUpdateChecker({
      installed: INSTALLED,
      isCheckEnabled: () => setting.isOn,
      findLatest: () => lookup.promise,
      download(release) {
        downloads.push(release);
        return Promise.resolve("a.msix");
      },
      install: noop,
      writeLog: noop
    });

    const checking = checker.check({ isManual: false });
    setting.isOn = false;
    lookup.resolve(releaseOf("a package"));
    await checking;
    assert.deepEqual(downloads, []);
  });

  it("still answers a person who asked meanwhile", async () => {
    const lookup = Promise.withResolvers<AppRelease>();
    const setting = { isOn: true };
    const checker = createUpdateChecker({
      installed: INSTALLED,
      isCheckEnabled: () => setting.isOn,
      findLatest: () => lookup.promise,
      download: () => Promise.resolve("a.msix"),
      install: noop,
      writeLog: noop
    });
    const automatic = checker.check({ isManual: false });
    const asked = checker.check({ isManual: true });
    setting.isOn = false;
    lookup.resolve(releaseOf("a package"));
    assert.deepEqual(await Promise.all([automatic, asked]), [UpdateCheck.READY, UpdateCheck.READY]);
  });

  it("looks anew when they are turned on again while it is stopping", async () => {
    const cleaning = Promise.withResolvers<undefined>();
    const progress = {
      lookups: 0,
      stops: 0
    };
    const setting = { isOn: true };
    const checker = createUpdateChecker({
      installed: INSTALLED,
      isCheckEnabled: () => setting.isOn,
      findLatest() {
        progress.lookups += 1;
        return Promise.resolve(releaseOf("a package"));
      },
      async download(_release, { throwIfStopped }) {
        const isFirst = progress.stops === 0;
        if (isFirst) {
          setting.isOn = false;
        }

        try {
          throwIfStopped();
          return "a.msix";
        } catch (error) {
          progress.stops += 1;
          await cleaning.promise;
          throw error;
        }
      },
      install: noop,
      writeLog: noop
    });
    const first = checker.check({ isManual: false });
    await until(() => progress.stops === 1);
    setting.isOn = true;
    const second = checker.check({ isManual: false });
    cleaning.resolve(undefined);
    assert.deepEqual(await Promise.all([first, second]), [UpdateCheck.READY, UpdateCheck.READY]);
    assert.equal(progress.lookups, 2);
  });
});

describe("installing while a later check downloads the same version again", () => {
  // The same version is published again with another package (a release built anew), so its file, which
  // is named after the version, is written over
  it("opens no half-written package", async context => {
    const folder = mkdtempSync(path.join(tmpdir(), "update-race-"));
    context.after(() =>
      rmSync(folder, {
        recursive: true,
        force: true
      })
    );
    const first = "the first package";
    const second = "the package built anew";
    const rest = Promise.withResolvers<undefined>();
    const published = { content: first };
    const openedHashes: string[] = [];

    function slowly(content: string) {
      const bytes = new TextEncoder().encode(content);
      const half = Math.floor(bytes.length / 2);
      return new ReadableStream<Uint8Array<ArrayBuffer>>({
        async start(controller) {
          controller.enqueue(bytes.slice(0, half));
          await rest.promise;
          controller.enqueue(bytes.slice(half));
          controller.close();
        }
      });
    }

    const checker = createUpdateChecker({
      installed: INSTALLED,
      isCheckEnabled: () => true,
      findLatest: () => Promise.resolve(releaseOf(published.content)),
      download: release =>
        downloadRelease({
          release,
          folder,
          fetchPackage: () =>
            Promise.resolve(new Response(published.content === first ? first : slowly(published.content)))
        }),
      install: opened => openedHashes.push(sha256Of(readFileSync(opened))),
      writeLog: noop
    });
    assert.equal(await checker.check({ isManual: false }), UpdateCheck.READY);

    published.content = second;
    const checking = checker.check({ isManual: false });
    // The download has come to writing, wherever it writes
    await until(() => readdirSync(folder).some(name => readFileSync(path.join(folder, name), "utf8") !== first));
    checker.install();
    rest.resolve(undefined);
    await checking;

    const whole = [sha256Of(first), sha256Of(second)];
    assert.deepEqual(
      openedHashes.filter(hash => !whole.includes(hash)),
      []
    );
  });
});
