import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createCaptionLog } from "@/pill/captions/caption-log.ts";
import { createPillState } from "@/pill/context.ts";
import type { PillCarry } from "@/pill/controller.ts";
import { CardKind } from "@/pill/flow/flow.ts";
import { SessionKind } from "@/pill/session/state/session.ts";
import { PRIMARY } from "@/pill/testing/fake-monitors.ts";

import { createRebuildableController, isAtRest } from "./rebuildable-controller.ts";

// Logic builds that record what each was given and whether it was stopped
function setup() {
  const resources = { window: "the pill's window" };
  const builds: {
    resources: typeof resources;
    carried: PillCarry | undefined;
    isStopped: boolean;
    triggers: KeyTrigger[];
  }[] = [];
  const carry: PillCarry = {
    state: createPillState(),
    captions: createCaptionLog({
      onChange: () => undefined,
      onLinkAdded: () => undefined
    }),
    follow: () => undefined,
    takeBack() {
      events.push("takeBack");
    }
  };
  const events: string[] = [];
  const failure = { isNextFailing: false };
  const controller = createRebuildableController(carried => {
    if (failure.isNextFailing) {
      throw new Error("a file saved half way");
    }

    const triggers: KeyTrigger[] = [];
    const build = {
      resources,
      carried,
      isStopped: false,
      triggers
    };
    builds.push(build);
    return {
      controller: {
        get isRunning() {
          return carry.state.conversation !== undefined;
        },
        view: () => undefined,
        async onTrigger(trigger: KeyTrigger) {
          build.triggers.push(trigger);
        },
        handOver: () => carry
      },
      stop() {
        build.isStopped = true;
        events.push("stop");
      },
      resume() {
        build.isStopped = false;
        events.push("resume");
      }
    };
  });
  return {
    controller,
    builds,
    resources,
    carry,
    events,
    failure
  };
}

describe("a pill at rest", () => {
  it("has no conversation, none on its way, and no card up", () => {
    assert.equal(isAtRest(createPillState()), true);

    const starting = createPillState();
    starting.session = {
      kind: SessionKind.STARTING,
      start: Symbol("start"),
      monitor: PRIMARY
    };
    assert.equal(isAtRest(starting), false);

    const choosing = createPillState();
    choosing.card = {
      kind: CardKind.WAYS,
      isByPerson: true
    };
    assert.equal(isAtRest(choosing), false);
  });
});

describe("a rebuildable controller", () => {
  it("stops the old logic and builds new logic over the same resources", () => {
    const { controller, builds, resources } = setup();
    controller.rebuild();
    assert.equal(builds.length, 2);
    assert.equal(builds[0]?.isStopped, true);
    assert.equal(builds[1]?.isStopped, false);
    assert.equal(builds[1]?.resources, resources);
  });

  it("hands the old logic's state to the new logic", () => {
    const { controller, builds, carry } = setup();
    assert.equal(builds[0]?.carried, undefined);
    controller.rebuild();
    assert.equal(builds[1]?.carried, carry);
  });

  it("stops the old logic before building, and resumes it with its changes when the new logic fails", async () => {
    const { controller, builds, events, failure } = setup();
    failure.isNextFailing = true;
    assert.throws(() => controller.rebuild(), /half way/);
    assert.equal(builds[0]?.isStopped, false);
    assert.deepEqual(events, ["stop", "takeBack", "resume"]);
    await controller.onTrigger(KeyTrigger.TAP);
    assert.deepEqual(builds[0]?.triggers, [KeyTrigger.TAP]);
  });

  it("sends calls to the newest logic", async () => {
    const { controller, builds } = setup();
    controller.rebuild();
    await controller.onTrigger(KeyTrigger.TAP);
    assert.deepEqual(builds[0]?.triggers, []);
    assert.deepEqual(builds[1]?.triggers, [KeyTrigger.TAP]);
  });
});
