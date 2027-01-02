import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import net from "node:net";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";

import { claimInstance, forwardTrigger, isInstanceRunning } from "./instance.ts";
import { KeyTrigger, parseKeyTrigger } from "./key-trigger.ts";

const LONGER_THAN_A_COPY_WAITS_MS = 60_000;
const SETTLE_MS = 50;
const WAIT_LIMIT_MS = 2000;
const POLL_MS = 10;

function uniquePipe() {
  return String.raw`\\.\pipe\GeminiLive.Activate.test-${randomUUID()}`;
}

async function until(condition: () => boolean) {
  const deadline = Date.now() + WAIT_LIMIT_MS;
  while (!condition() && Date.now() < deadline) {
    await new Promise(resolve => setTimeout(resolve, POLL_MS));
  }
}

describe("key trigger", () => {
  it("knows exactly the three names", () => {
    assert.equal(parseKeyTrigger("HoldStart"), KeyTrigger.HOLD_START);
    assert.equal(parseKeyTrigger("holdstart"), undefined);
    assert.equal(parseKeyTrigger(""), undefined);
  });
});

// An app that never answers; `onPress` is what it does when a press reaches it
async function serveInSilence({ pipePath, onPress }: { pipePath: string; onPress: (socket: net.Socket) => void }) {
  const server = net.createServer(socket => {
    socket.on("error", noop);
    socket.once("data", () => onPress(socket));
  });
  await new Promise<void>(resolve => {
    server.listen(pipePath, resolve);
  });
  return server;
}

describe("a press handed to an app that does not answer", () => {
  it("is taken all the same, as an app too busy to answer hears it later", async context => {
    context.mock.timers.enable({ apis: ["setTimeout"] });
    const pipePath = uniquePipe();
    const server = await serveInSilence({
      pipePath,
      onPress: () => context.mock.timers.tick(LONGER_THAN_A_COPY_WAITS_MS)
    });
    assert.equal(
      await forwardTrigger({
        pipePath,
        trigger: KeyTrigger.TAP
      }),
      true
    );
    server.close();
  });

  it("is not taken when the app goes away meanwhile, so the copy becomes the app with it", async () => {
    const pipePath = uniquePipe();
    const server = await serveInSilence({
      pipePath,
      onPress: socket => socket.destroy()
    });
    assert.equal(
      await forwardTrigger({
        pipePath,
        trigger: KeyTrigger.TAP
      }),
      false
    );
    server.close();
  });
});

describe("claimInstance", () => {
  it("makes the first process primary and forwards the second's trigger to it", async () => {
    const pipePath = uniquePipe();
    const received: string[] = [];
    const first = await claimInstance({
      pipePath,
      onTrigger: trigger => received.push(trigger)
    });
    assert.equal(first.isPrimary, true);

    const second = await claimInstance({
      pipePath,
      trigger: KeyTrigger.HOLD_START,
      onTrigger: () => assert.fail("a second process is never primary")
    });
    assert.deepEqual(second, {
      isPrimary: false,
      isForwarded: true
    });
    await until(() => received.length === 1);
    assert.deepEqual(received, [KeyTrigger.HOLD_START]);

    if (first.isPrimary) {
      await first.close();
    }
  });

  it("forwards a tap when the second launch carried no trigger", async () => {
    const pipePath = uniquePipe();
    const received: string[] = [];
    const first = await claimInstance({
      pipePath,
      onTrigger: trigger => received.push(trigger)
    });
    await claimInstance({
      pipePath,
      onTrigger: () => undefined
    });
    await until(() => received.length === 1);
    assert.deepEqual(received, [KeyTrigger.TAP]);

    if (first.isPrimary) {
      await first.close();
    }
  });

  it("a ping or an unknown trigger never starts anything", async () => {
    const pipePath = uniquePipe();
    const received: string[] = [];
    const first = await claimInstance({
      pipePath,
      onTrigger: trigger => received.push(trigger)
    });
    assert.equal(await isInstanceRunning({ pipePath }), true);
    const socket = net.connect(pipePath);
    socket.write(
      `${JSON.stringify({
        id: 1,
        type: "trigger",
        data: "Bogus",
        timestamp: 1
      })}\n`
    );
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    socket.destroy();
    assert.deepEqual(received, []);

    if (first.isPrimary) {
      await first.close();
    }
  });

  it("is told of a start nobody asked for as no press", async () => {
    const pipePath = uniquePipe();
    const received: string[] = [];
    const first = await claimInstance({
      pipePath,
      onTrigger: trigger => received.push(trigger)
    });
    const second = await claimInstance({
      pipePath,
      trigger: null,
      onTrigger: () => assert.fail("a second process is never primary")
    });
    assert.deepEqual(second, {
      isPrimary: false,
      isForwarded: true
    });
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.deepEqual(received, []);

    if (first.isPrimary) {
      await first.close();
    }
  });

  it("reports no instance when nothing serves the pipe", async () => {
    assert.equal(await isInstanceRunning({ pipePath: uniquePipe() }), false);
  });
});
