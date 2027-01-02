import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";
import { BrowserEvent, BrowserState, createSignInWindow, step } from "@/wiring/ui-thread/sign-in/sign-in-window.ts";

const { states: STATES, steps: STEPS } = walkStates<BrowserState, BrowserEvent>({
  starts: [BrowserState.IDLE],
  moves: Object.values(BrowserEvent),
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

describe("the sign-in browser's steps, in every state", () => {
  it("reaches each state", () => {
    assert.deepEqual(new Set(STATES), new Set(Object.values(BrowserState)));
  });

  it("has a window follow every press, and none a cancel or a sign-out", () => {
    for (const { move, next } of STEPS) {
      if (move !== BrowserEvent.EMPTIED) {
        assert.equal(next === BrowserState.PREPARING, move === BrowserEvent.OPEN);
      }
    }
  });

  it("empties the browser on every sign-out, and is done with it only once it is empty", () => {
    for (const { state, move, next } of STEPS) {
      assert.ok(move !== BrowserEvent.FORGET || next === BrowserState.EMPTYING);
      const isDone = state !== BrowserState.IDLE && next === BrowserState.IDLE;
      assert.ok(!isDone || move === BrowserEvent.EMPTIED);
    }
  });

  it("is idle after every emptying", () => {
    for (const { move, next } of STEPS) {
      assert.ok(move !== BrowserEvent.EMPTIED || next === BrowserState.IDLE);
    }
  });
});

// A browser whose emptying ends when the test says so, and the window on it
function setup({ open = () => Promise.resolve() }: { open?: () => Promise<void> } = {}) {
  const calls: string[] = [];
  const world = { isOpen: false };
  const emptyings: PromiseWithResolvers<void>[] = [];
  const window = createSignInWindow({
    signIn: {
      get isOpen() {
        return world.isOpen;
      },
      async open() {
        calls.push(world.isOpen ? "bring to front" : "open");
        await open();
        world.isOpen = true;
      },
      cancel() {
        world.isOpen = false;
        calls.push("cancel");
      }
    },
    profile: {
      forget() {
        calls.push("empty");
        const emptying = Promise.withResolvers<void>();
        emptyings.push(emptying);
        return emptying.promise;
      }
    }
  });
  return {
    window,
    calls,
    world,
    emptyings
  };
}

describe("the sign-in window over its browser", () => {
  it("empties the browser once for presses in quick succession", async () => {
    const { window, calls, emptyings } = setup();
    const presses = [window.open(), window.open()];
    emptyings[0]?.resolve();
    await Promise.all(presses);
    assert.equal(calls.filter(call => call === "empty").length, 1);
    assert.equal(calls[1], "open");
  });

  it("leaves the browser of a window that is up alone", async () => {
    const { window, calls, world } = setup();
    world.isOpen = true;
    await window.open();
    assert.deepEqual(calls, ["bring to front"]);
  });

  it("opens nothing once the press was cancelled, and answers it all the same", async () => {
    const { window, calls, emptyings } = setup();
    const press = window.open();
    window.cancel();
    emptyings[0]?.resolve();
    await press;
    assert.deepEqual(calls, ["empty", "cancel"]);
  });

  it("is in use from the press until the window is gone, so no newer code takes its place meanwhile", async () => {
    const { window, emptyings } = setup();
    assert.equal(window.isInUse, false);
    const press = window.open();
    assert.equal(window.isInUse, true);
    emptyings[0]?.resolve();
    await press;
    assert.equal(window.isInUse, true);
    window.cancel();
    assert.equal(window.isInUse, false);
  });

  it("opens for a press after a cancelled one", async () => {
    const { window, calls, emptyings } = setup();
    void window.open();
    window.cancel();
    const press = window.open();
    emptyings[0]?.resolve();
    await press;
    assert.equal(calls.includes("open"), true);
  });

  it("waits with a sign-in until a sign-out has emptied the browser", async () => {
    const { window, calls, emptyings } = setup();
    const signOut = window.forgetBrowser();
    const press = window.open();
    assert.deepEqual(calls, ["cancel", "empty"]);
    emptyings[0]?.resolve();
    await Promise.all([signOut, press]);
    assert.deepEqual(calls, ["cancel", "empty", "open"]);
  });

  it("empties the browser again for a sign-out that comes the moment its window opens", async () => {
    const signOuts: Promise<void>[] = [];
    const { window, calls, emptyings } = setup({
      open() {
        signOuts.push(window.forgetBrowser());
        return Promise.resolve();
      }
    });
    const press = window.open();
    emptyings[0]?.resolve();
    await press;
    assert.deepEqual(calls, ["empty", "open", "cancel", "empty"]);
    emptyings[1]?.resolve();
    await Promise.all(signOuts);
  });

  it("says when the browser could not be emptied, and empties it again for the next", async () => {
    const { window, calls, emptyings } = setup();
    const press = window.open();
    emptyings[0]?.reject(new Error("files in use"));
    await assert.rejects(press, /files in use/);
    const next = window.open();
    emptyings[1]?.resolve();
    await next;
    assert.deepEqual(calls, ["empty", "empty", "open"]);
  });

  it("says when the window failed to open, and empties the browser again for the next", async () => {
    const { window, calls, emptyings } = setup({ open: () => Promise.reject(new Error("no browser")) });
    const press = window.open();
    emptyings[0]?.resolve();
    await assert.rejects(press, /no browser/);
    void window.open();
    assert.deepEqual(calls, ["empty", "open", "empty"]);
  });
});
