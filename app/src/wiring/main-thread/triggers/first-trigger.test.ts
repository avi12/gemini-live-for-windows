import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { ActivationKind } from "@/entry/activation/activation.ts";

import { firstTriggerOf } from "./first-trigger.ts";

describe("the first trigger", () => {
  it("only readies the app on a sign-in start after the first run", () => {
    assert.equal(
      firstTriggerOf({
        activation: {
          kind: ActivationKind.STARTUP
        },
        isFirstRun: false
      }),
      undefined
    );
  });

  it("shows the pill as a tap on the first run, however the app started", () => {
    for (const kind of [ActivationKind.STARTUP, ActivationKind.RECOVERED, ActivationKind.LAUNCH]) {
      assert.equal(
        firstTriggerOf({
          activation: {
            kind
          },
          isFirstRun: true
        }),
        KeyTrigger.TAP
      );
    }
  });
});
