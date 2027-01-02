import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { failureWords } from "@/anonymous/failure-words.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind } from "@/contracts/live-engine.ts";

const KINDS = [EngineKind.ANONYMOUS, EngineKind.GOOGLE];

describe("failureWords", () => {
  for (const kind of KINDS) {
    it(`words every failure on ${kind}, bare or with its detail`, () => {
      for (const failure of Object.values(AnonymousFailure)) {
        const words = failureWords({
          reason: failure,
          kind
        });
        assert.ok(words);
        assert.equal(
          failureWords({
            reason: `${failure}: some detail`,
            kind
          }),
          words
        );
      }
    });

    it(`says a robot check on ${kind} in words and points at the Account card`, () => {
      const words = failureWords({
        reason: AnonymousFailure.ROBOT_CHECK,
        kind
      });
      assert.match(words ?? "", /checking this connection/);
      assert.match(words ?? "", /Account/);
    });
  }

  it("never tells someone with an account that they have none", () => {
    const words = failureWords({
      reason: AnonymousFailure.SETUP_REJECTED,
      kind: EngineKind.GOOGLE
    });
    assert.match(words ?? "", /with this account/);
  });

  it("leaves a reason that is not ours alone", () => {
    assert.equal(
      failureWords({
        reason: "Your API key was rejected",
        kind: EngineKind.API_KEY
      }),
      undefined
    );
  });
});
