import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { checkApiKey, KeyFailure } from "@/live/api/check-api-key.ts";
import { createFakeNetwork, flush, TEST_KEY } from "@/live/fakes.ts";

function check(network: ReturnType<typeof createFakeNetwork>) {
  return checkApiKey({
    key: TEST_KEY,
    model: "gemini-live-test",
    voice: "Kore",
    log: () => undefined,
    connect: network.connect
  });
}

describe("checking an API key", () => {
  it("accepts a key the Live API sets a conversation up with, and closes the socket", async () => {
    const network = createFakeNetwork();
    assert.deepEqual(await check(network), { isUsable: true });
    assert.ok(network.urls[0]?.endsWith(`?key=${TEST_KEY}`));
  });

  it("refuses a key the server closes the setup on, with the server's reason", async () => {
    const network = createFakeNetwork({ isSetupAnswered: false });
    const pending = check(network);
    await flush();
    network.sockets[0]?.serverClose({
      code: 1007,
      reason: "API key not valid"
    });
    assert.deepEqual(await pending, {
      isUsable: false,
      failure: KeyFailure.REFUSED,
      detail: "Setup rejected: API key not valid"
    });
  });

  it("reports the Live API as unreachable when no socket can be made", async () => {
    const network = createFakeNetwork();
    network.failConnect();
    const result = await check(network);
    assert.equal(result.isUsable, false);
    assert.equal(result.isUsable === false && result.failure, KeyFailure.UNREACHABLE);
  });

  it("gives up on a setup the server never answers", async () => {
    const network = createFakeNetwork({ isSetupAnswered: false });
    const result = await checkApiKey({
      key: TEST_KEY,
      model: "gemini-live-test",
      voice: "Kore",
      log: () => undefined,
      connect: network.connect,
      timeoutMilliseconds: 20
    });
    assert.equal(result.isUsable === false && result.failure, KeyFailure.TIMED_OUT);
  });
});
