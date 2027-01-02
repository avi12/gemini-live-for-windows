import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { fetchAccountVoices, parseAccountVoices } from "./account-voices.ts";

const VOICES = [
  ["ursa", "en", "Ursa", "Engaged", ["Hello"], 1, "Bye", false, false],
  ["E22", "en", "Polaris", "", ["Hello"], 1, "Bye", false, false]
];
const LISTED = [
  {
    id: "ursa",
    label: "Ursa",
    description: "Engaged"
  },
  {
    id: "E22",
    label: "Polaris",
    description: ""
  }
];

function bodyOf(answer: string | null) {
  return `)]}'\n\n${JSON.stringify([
    ["wrb.fr", "ehqUIc", answer, null, null, null, "generic"],
    ["di", 1]
  ])}`;
}

describe("the account's voices", () => {
  it("are read from Google's answer, described or not", () => {
    assert.deepEqual(parseAccountVoices(bodyOf(JSON.stringify([VOICES, ["ursa", "en", "Hi"]]))), LISTED);
  });

  it("are none in a refusal or another answer", () => {
    assert.deepEqual(parseAccountVoices(bodyOf(null)), []);
    assert.deepEqual(parseAccountVoices("<html></html>"), []);
  });

  it("are asked for with the account's token, for every language", async () => {
    const bodies: string[] = [];
    const voices = await fetchAccountVoices({
      tokens: {
        get: () =>
          Promise.resolve({
            host: "host.test",
            apiKey: "key",
            serverToken: "server",
            speechKey: undefined,
            requestToken: "token",
            buildLabel: undefined,
            pageSession: undefined
          }),
        clear: () => undefined
      },
      fetch(_url, init) {
        bodies.push(init?.body instanceof URLSearchParams ? init.body.toString() : "");
        return Promise.resolve(new Response(bodyOf(JSON.stringify([VOICES]))));
      }
    });
    assert.deepEqual(voices, LISTED);
    const sent = new URLSearchParams(bodies[0]);
    assert.equal(sent.get("at"), "token");
    assert.match(sent.get("f.req") ?? "", /en-US.*true/u);
  });
});
