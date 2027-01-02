import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TOKEN_TTL_MS } from "@/anonymous/session/constants.ts";
import { createFakeTokens, pageResponse, TEST_HOST } from "@/anonymous/session/fakes.ts";

describe("page tokens", () => {
  it("starts Live without a speech key", async () => {
    const { provider } = createFakeTokens({
      reply: () => pageResponse('"GK6dn":"h","d2zJAe":"k","PI9WOb":"t"')
    });
    assert.equal((await provider.get()).speechKey, undefined);
  });

  it("reads the page's values and caches them within the ttl", async () => {
    let clock = 0;
    const { provider, state } = createFakeTokens({ now: () => clock });
    const first = await provider.get();
    clock = TOKEN_TTL_MS - 1;
    const second = await provider.get();
    assert.deepEqual(first, {
      host: TEST_HOST,
      apiKey: "KEY",
      serverToken: "TOK",
      speechKey: "SPEECH",
      requestToken: undefined,
      buildLabel: undefined,
      pageSession: undefined
    });
    assert.equal(second, first);
    assert.equal(state.reads, 1);
  });

  it("reads again after the ttl or a clear", async () => {
    let clock = 0;
    const { provider, state } = createFakeTokens({ now: () => clock });
    await provider.get();
    clock = TOKEN_TTL_MS;
    await provider.get();
    provider.clear();
    await provider.get();
    assert.equal(state.reads, 3);
  });

  it("answers whoever waited for a read that a clear overtook, and keeps only the one after it", async () => {
    const tokens = ["OLD", "NEW"];
    const { provider, state } = createFakeTokens({
      reply: () => pageResponse(`"GK6dn":"h","d2zJAe":"k","PI9WOb":"${tokens.shift()}"`)
    });
    const overtaken = provider.get();
    provider.clear();
    const [first, second] = await Promise.all([overtaken, provider.get()]);
    assert.equal(first.serverToken, "OLD");
    assert.equal(second.serverToken, "NEW");
    assert.equal(await provider.get(), second);
    assert.equal(state.reads, 2);
  });

  it("shares one read between concurrent callers", async () => {
    const { provider, state } = createFakeTokens();
    await Promise.all([provider.get(), provider.get(), provider.get()]);
    assert.equal(state.reads, 1);
  });

  it("does not cache a failure", async () => {
    let isBlocked = true;
    const { provider, state } = createFakeTokens({
      reply: () =>
        isBlocked
          ? new Response(null, {
              status: 302,
              headers: {
                location: "https://www.google.com/sorry/x"
              }
            })
          : pageResponse()
    });
    await assert.rejects(provider.get(), /robotCheck/);
    isBlocked = false;
    await provider.get();
    assert.equal(state.reads, 2);
  });

  it("decodes JSON escapes in a value", async () => {
    const { provider } = createFakeTokens({
      reply: () => pageResponse('"GK6dn":"https:\\/\\/h.test","d2zJAe":"k","PI9WOb":"t"')
    });
    assert.equal((await provider.get()).host, "https://h.test");
  });
});
