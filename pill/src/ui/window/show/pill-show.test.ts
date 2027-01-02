import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { pillShowMotion } from "@/ui/window/show/pill-show.ts";
import { isShowMoving, nextShowPhase, ShowEvent, ShowPhase } from "@/ui/window/show/show-phase.ts";

// The pill's container, which notes what plays on it; a test ends the last motion by hand
function createFakePill() {
  const played: {
    opacities: unknown[];
    isCancelled: boolean;
    end: () => void;
  }[] = [];
  const node = {
    animate(keyframes: { opacity?: unknown }[]) {
      const { promise, resolve, reject } = Promise.withResolvers<undefined>();
      // A cancelled animation nobody waited for is no failure, as in a browser
      promise.catch(() => undefined);
      const animation = {
        opacities: keyframes.map(({ opacity }) => opacity),
        isCancelled: false,
        end: () => resolve(undefined)
      };
      played.push(animation);
      return {
        cancel() {
          animation.isCancelled = true;
          reject(new Error("cancelled"));
        },
        finished: promise
      };
    }
  };
  return {
    node,
    played,
    get running() {
      return played.filter(({ isCancelled }) => !isCancelled);
    }
  };
}

// The phase and the motion together, as show-state.svelte.ts puts them together
function createShow() {
  const state: { phase: ShowPhase } = { phase: ShowPhase.HIDDEN };
  const motion = pillShowMotion({
    readPhase: () => state.phase,
    onSettled: () => tell(ShowEvent.SETTLED)
  });

  function tell(event: ShowEvent) {
    const last = state.phase;
    state.phase = nextShowPhase({
      phase: last,
      event
    });

    if (state.phase !== last) {
      motion.follow(state.phase);
    }
  }

  return {
    get phase() {
      return state.phase;
    },
    tell,
    attach: motion.attach
  };
}

async function settle() {
  await new Promise(resolve => {
    setImmediate(resolve);
  });
}

// A show that was told these, each motion played to its end but the last
async function shownUpTo(events: ShowEvent[]) {
  const show = createShow();
  const pill = createFakePill();
  const detach = show.attach(pill.node);
  for (const event of events) {
    pill.played.at(-1)?.end();
    await settle();
    show.tell(event);
  }

  return {
    show,
    pill,
    detach
  };
}

const PATHS = {
  [ShowPhase.HIDDEN]: [],
  [ShowPhase.RISING]: [ShowEvent.SHOW],
  [ShowPhase.RESTING]: [ShowEvent.SHOW, ShowEvent.SHOW],
  [ShowPhase.SINKING]: [ShowEvent.SHOW, ShowEvent.HIDE]
};

describe("the motion of the pill's show and hide", () => {
  it("rests once the rise has played, and hides once the sink has", async () => {
    const { show, pill } = await shownUpTo([ShowEvent.SHOW]);
    assert.equal(show.phase, ShowPhase.RISING);
    pill.played.at(-1)?.end();
    await settle();
    assert.equal(show.phase, ShowPhase.RESTING);
    show.tell(ShowEvent.HIDE);
    pill.played.at(-1)?.end();
    await settle();
    assert.equal(show.phase, ShowPhase.HIDDEN);
  });

  it("does not hide a pill shown again on its way down when the old sink reports late", async () => {
    const { show, pill } = await shownUpTo([ShowEvent.SHOW, ShowEvent.HIDE]);
    const sink = pill.played.at(-1);
    sink?.end();
    show.tell(ShowEvent.SHOW);
    await settle();
    assert.equal(show.phase, ShowPhase.RISING);
    assert.equal(pill.running.length, 1);
  });

  it("plays the rise once the pill is built, when it was asked for before", () => {
    const show = createShow();
    const pill = createFakePill();
    show.tell(ShowEvent.SHOW);
    show.attach(pill.node);
    assert.deepEqual(
      pill.running.map(({ opacities }) => opacities),
      [[0, 1]]
    );
  });

  it("settles where it was heading when it is built again in any phase, with the pill posed there", async () => {
    for (const [phase, path] of Object.entries(PATHS)) {
      const { show, pill, detach } = await shownUpTo(path);
      assert.equal(show.phase, phase);
      detach();
      await settle();
      const rebuilt = createFakePill();
      show.attach(rebuilt.node);
      await settle();
      const isUp = phase === ShowPhase.RISING || phase === ShowPhase.RESTING;
      assert.equal(isShowMoving(show.phase), false, phase);
      assert.equal(show.phase, isUp ? ShowPhase.RESTING : ShowPhase.HIDDEN, phase);
      assert.equal(pill.running.length, 0, phase);
      const pose = isUp ? 1 : 0;
      assert.deepEqual(
        rebuilt.running.map(({ opacities }) => opacities),
        [[pose, pose]],
        phase
      );
    }
  });
});
