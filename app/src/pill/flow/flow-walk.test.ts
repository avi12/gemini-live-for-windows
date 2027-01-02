import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { started } from "@/pill/testing/expected-view.ts";
import { report, settle } from "@/pill/testing/fake-pill.ts";

// Every run of presses up to a length, over the whole controller: whatever was pressed, and however
// quickly, the conversation, the microphone and the card must agree once it settles

type Pill = Awaited<ReturnType<typeof started>>;

const ACCOUNT = {
  name: "Alex Example",
  pictureUri: null
};
const PUBLIC_VOICE = {
  name: "Soft",
  description: ""
};
const ACCOUNT_VOICE = {
  name: "Polaris",
  description: ""
};
const LENGTH = 3;
const FAILING = "the conversation ends by itself";

function runningIn({ engines }: Pill) {
  return engines.filter(({ calls }) => calls.disposed === 0);
}

function press(action: PillAction) {
  return {
    name: JSON.stringify(action),
    run: (pill: Pill) => pill.controller.apply(action)
  };
}

const MOVES = [
  press({ kind: PillActionKind.OPEN_CONNECTION }),
  press({ kind: PillActionKind.OPEN_SIGN_IN_STEPS }),
  press({ kind: PillActionKind.SIGN_IN_GOOGLE }),
  press({ kind: PillActionKind.CONTINUE_WITH_GOOGLE }),
  press({ kind: PillActionKind.DISCONNECT_GOOGLE }),
  press({ kind: PillActionKind.CLOSE_CONNECTION }),
  press({
    kind: PillActionKind.SET_ENGINE,
    engine: EngineKind.ANONYMOUS
  }),
  press({
    kind: PillActionKind.SET_ENGINE,
    engine: EngineKind.API_KEY
  }),
  press({
    kind: PillActionKind.SUBMIT_KEY,
    key: "key"
  }),
  press({
    kind: PillActionKind.CHECK_KEY,
    key: "typed"
  }),
  press({ kind: PillActionKind.OPEN_VOICES }),
  press({ kind: PillActionKind.ADD_VOICES }),
  press({ kind: PillActionKind.CLOSE_VOICES }),
  press({
    kind: PillActionKind.USE_VOICE,
    voice: PUBLIC_VOICE.name
  }),
  press({
    kind: PillActionKind.USE_VOICE,
    voice: ACCOUNT_VOICE.name
  }),
  {
    name: "signs in, in the window",
    run(pill: Pill) {
      report({
        listeners: pill.listeners.signedIn,
        value: ACCOUNT
      });
      return Promise.resolve();
    }
  },
  {
    name: "the Copilot key",
    run: (pill: Pill) => pill.controller.onTrigger(KeyTrigger.TAP)
  },
  {
    name: FAILING,
    run(pill: Pill) {
      for (const fake of runningIn(pill)) {
        fake.emit({
          kind: LiveEventKind.ENDED,
          reason: "The connection dropped"
        });
      }

      return Promise.resolve();
    }
  }
];

function runsOf(length: number) {
  let runs: (typeof MOVES)[] = [[]];
  for (let i = 0; i < length; i += 1) {
    runs = runs.flatMap(run => MOVES.map(move => [...run, move]));
  }

  return runs;
}

async function startedWith({ isSignedIn }: { isSignedIn: boolean }) {
  const pill = await started({
    engineKind: EngineKind.ANONYMOUS,
    hasApiKey: false
  });
  pill.world.googleAccount = isSignedIn ? ACCOUNT : null;
  pill.world.voices = {
    voices: [PUBLIC_VOICE],
    current: PUBLIC_VOICE.name
  };
  return pill;
}

function assertAgrees({ pill, name }: { pill: Pill; name: string }) {
  const view = pill.controller.view();
  assert.ok(view, name);
  const running = runningIn(pill);
  const isTrial = view.voicePicker?.isTrial ?? false;
  const cards = [view.isConnectionOpen, view.voicePicker !== null].filter(Boolean);
  assert.ok(cards.length <= 1, `two cards: ${name}`);
  const windowCall = pill.calls.findLast(call => call === "signInGoogle" || call === "cancelSignIn");
  const isWaiting = view.isSigningIn || view.voicePicker?.isAdding === true;
  assert.ok(windowCall !== "signInGoogle" || isWaiting, `a sign-in window nobody waits for: ${name}`);
  assert.equal(view.isCheckingKey, false, `a key checked for ever: ${name}`);
  const isLetGoTwice = pill.engines.some(({ calls }) => calls.disposed > 1);
  assert.ok(!isLetGoTwice, `let go of twice: ${name}`);
  assert.equal(pill.world.besideAnother, 0, `two conversations at once: ${name}`);

  if (!view.isShown) {
    assert.equal(running.length, 0, `runs while hidden: ${name}`);
    return;
  }

  // It says it listens exactly while a conversation runs, and is never left on its way to one
  assert.equal(running.length, view.status === LiveStatus.LISTENING ? 1 : 0, `says "${view.status}": ${name}`);
  assert.notEqual(view.status, LiveStatus.CONNECTING, `connecting for ever: ${name}`);
  const [conversation] = running;
  if (!conversation) {
    assert.ok(name.includes(FAILING), `no conversation: ${name}`);
    return;
  }

  assert.equal(conversation.engine.kind, isTrial ? EngineKind.GOOGLE : view.engine, `runs on: ${name}`);
  assert.equal(conversation.engine.isMuted, cards.length > 0, `microphone: ${name}`);
}

// Each press may have a conversation to let go of and a choice to save, one after the other
const TURNS_TO_SETTLE = 2 * LENGTH;

async function walkEveryRun({
  isSignedIn,
  isQuick,
  isSlow
}: {
  isSignedIn: boolean;
  isQuick: boolean;
  // Letting go and saving take a while, so the next press lands in the middle of them
  isSlow: boolean;
}) {
  for (const run of runsOf(LENGTH)) {
    const pill = await startedWith({ isSignedIn });
    if (isSlow) {
      pill.world.takeTime = settle;
    }

    for (const move of run) {
      const moving = move.run(pill);
      if (!isQuick) {
        await moving;
        await settle();
      }
    }

    for (let i = 0; i < TURNS_TO_SETTLE; i += 1) {
      await settle();
    }

    assertAgrees({
      pill,
      name: run.map(({ name }) => name).join(", ")
    });
  }
}

describe("every run of presses", () => {
  for (const isSignedIn of [true, false]) {
    for (const isQuick of [true, false]) {
      const account = isSignedIn ? "an account signed in before" : "nobody signed in";
      it(`settles on one state with ${account}, pressed ${isQuick ? "at once" : "one by one"}`, () =>
        walkEveryRun({
          isSignedIn,
          isQuick,
          isSlow: false
        }));
    }
  }

  it("never has two conversations at once, however long letting go and saving take", () =>
    walkEveryRun({
      isSignedIn: true,
      isQuick: true,
      isSlow: true
    }));
});
