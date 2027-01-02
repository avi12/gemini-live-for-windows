import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { ActivationKind, RECOVERED_ARGUMENT, STARTUP_TASK_ACTIVATION_KIND } from "@/entry/activation/activation.ts";
import { readActivation } from "@/entry/activation/packaged-activation.ts";

describe("how this process was started", () => {
  it("is told by its argument without asking Windows, so that a press waits for nothing", async () => {
    function readKind() {
      return assert.fail("Windows was asked");
    }

    assert.deepEqual(
      await readActivation({
        args: ["geminilive-key://?state=HoldStart"],
        readKind
      }),
      {
        kind: ActivationKind.KEY,
        trigger: KeyTrigger.HOLD_START
      }
    );
    assert.deepEqual(
      await readActivation({
        args: [RECOVERED_ARGUMENT],
        readKind
      }),
      { kind: ActivationKind.RECOVERED }
    );
  });

  it("is told by Windows when there is no argument", async () => {
    const kinds = [
      [STARTUP_TASK_ACTIVATION_KIND, ActivationKind.STARTUP],
      [0, ActivationKind.LAUNCH],
      [undefined, ActivationKind.LAUNCH]
    ] as const;
    for (const [packagedKind, kind] of kinds) {
      assert.deepEqual(
        await readActivation({
          args: [],
          readKind: () => Promise.resolve(packagedKind)
        }),
        { kind }
      );
    }
  });
});
