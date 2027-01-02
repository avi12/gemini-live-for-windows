import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";

import { createAnonymousEngine } from "@/anonymous/engine/anonymous-engine.ts";
import { resetRobotCheckPause } from "@/anonymous/robot-check-pause.ts";
import { createFakeDecoder, createFakeWire, redirectResponse } from "@/anonymous/session/fakes.ts";
import { createTokenProvider } from "@/anonymous/session/tokens.ts";
import { EngineKind } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createFakeAudio, createFakeScreen, flush } from "@/live/fakes.ts";
import { createPillController } from "@/pill/controller.ts";
import { createFakeDeps, createFakeListeners, createFakeWorld } from "@/pill/testing/fake-deps.ts";

const SETTLE_TURNS = 12;
const ROBOT_CHECK_URL = "https://www.google.com/sorry/index?continue=x";

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

// The pill over the real no-account engine, whose page Google answers by hand
function build() {
  const reads: PromiseWithResolvers<Response>[] = [];
  const tokens = createTokenProvider({
    readPage() {
      const read = Promise.withResolvers<Response>();
      reads.push(read);
      return read.promise;
    },
    now: Date.now
  });
  const deps = createFakeDeps({
    world: createFakeWorld({
      engineKind: EngineKind.ANONYMOUS,
      hasApiKey: false
    }),
    engines: [],
    calls: [],
    logs: [],
    listeners: createFakeListeners(),
    queue: {
      next: {}
    },
    isPackaged: true
  });
  const controller = createPillController({
    ...deps,
    engines: {
      create: ({ kind, monitor }) =>
        createAnonymousEngine({
          kind,
          monitor,
          audio: createFakeAudio().audio,
          screen: createFakeScreen([new Uint8Array([1])]).source,
          log: () => undefined,
          session: {
            fetch: createFakeWire().fetch,
            tokens,
            createDecoder: createFakeDecoder().factory
          }
        }).engine
    }
  });

  async function tap() {
    void controller.onTrigger(KeyTrigger.TAP);
    await settle();
  }

  async function answerWithRobotCheck() {
    reads.at(-1)?.resolve(redirectResponse(ROBOT_CHECK_URL));
    await settle();
  }

  return {
    controller,
    reads,
    tap,
    answerWithRobotCheck
  };
}

describe("the robot check, seen once the pill was put away", () => {
  afterEach(resetRobotCheckPause);

  it("holds back the next conversation's requests all the same", async () => {
    const { controller, reads, tap, answerWithRobotCheck } = build();
    await tap();
    assert.equal(reads.length, 1);
    await controller.apply({ kind: PillActionKind.END });
    await answerWithRobotCheck();
    await tap();
    const asked = reads.length;
    await answerWithRobotCheck();
    controller.dispose();

    assert.equal(asked, 1, "Google is asked again right after its robot check");
  });
});
