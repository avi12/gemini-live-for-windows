import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, mock, test } from "node:test";

import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

import { LiveStatus } from "@/contracts/live-engine.ts";
import { Direction, GlicMessage, GlicState, PageError } from "@/google/protocols/glic.ts";

import { GlicHostEventKind } from "./glic-events.ts";
import {
  BREAKS,
  cookie,
  flush,
  KEY_EVENTS_FOR_HI,
  pageSends,
  PULL_ID,
  RESTART_BUDGET,
  setup
} from "./glic-host-harness.ts";

beforeEach(() => {
  mock.timers.enable({ apis: ["setTimeout", "Date"] });
});

afterEach(() => {
  mock.timers.reset();
});

describe("the mute", () => {
  test("holds through a resumed call, and isn't sent again while unmuted", async () => {
    const { host, factory } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    await host.setMuted(true);
    pageSends({
      view: factory.latest,
      type: GlicMessage.STATE,
      data: GlicState.RESUMING
    });
    pageSends({
      view: factory.latest,
      type: GlicMessage.STATE,
      data: GlicState.LISTENING
    });
    await flush();
    assert.equal(factory.latest?.requestsOf(GlicMessage.SET_MUTED).length, 2);
    await host.setMuted(false);
    pageSends({
      view: factory.latest,
      type: GlicMessage.STATE,
      data: GlicState.LISTENING
    });
    await flush();
    assert.equal(factory.latest?.requestsOf(GlicMessage.SET_MUTED).length, 3);
  });
});

describe("reports from the page", () => {
  test("captions and states become events", async () => {
    const { host, factory, events } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    pageSends({
      view: factory.latest,
      type: GlicMessage.TRANSCRIPT,
      data: {
        text: "hi",
        direction: Direction.USER,
        index: 2
      }
    });
    pageSends({
      view: factory.latest,
      type: GlicMessage.STATE,
      data: GlicState.RESUMING
    });
    pageSends({
      view: factory.latest,
      type: GlicMessage.STATE,
      data: "nonsense"
    });
    assert.deepEqual(events, [
      {
        kind: GlicHostEventKind.CAPTION,
        text: "hi",
        isUser: true,
        index: 2
      },
      {
        kind: GlicHostEventKind.STATE,
        isListening: false
      }
    ]);
  });

  test("a broken Live reloads the page three times, then fails", async () => {
    const { host, factory, events } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    void host.start();
    for (let iBreak = 0; iBreak < BREAKS; iBreak += 1) {
      pageSends({
        view: factory.latest,
        type: GlicMessage.ERROR,
        data: PageError.LIVE_BROKE
      });
    }

    const reconnecting = events.filter(
      event => event.kind === GlicHostEventKind.NOTICE && event.notice === LiveStatus.RECONNECTING
    );
    assert.equal(reconnecting.length, RESTART_BUDGET);
    assert.deepEqual(events.at(-1), {
      kind: GlicHostEventKind.FAILED,
      message: "Gemini Live stopped working"
    });
    assert.equal(factory.latest?.navigations.length, RESTART_BUDGET + 1);
  });

  test("the page's picture pull is answered from the shared view", async () => {
    const { host, factory } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    factory.latest?.fromPage({
      id: PULL_ID,
      type: GlicMessage.CAPTURE,
      data: null,
      timestamp: 0
    });
    await flush();
    const reply = factory.latest?.posted.find(createGuard(z.looseObject({ replyTo: z.literal(PULL_ID) })));
    assert.deepEqual(reply, {
      replyTo: PULL_ID,
      res: {
        data: "AQI=",
        mimeType: "image/jpeg",
        width: 10,
        height: 5
      }
    });
  });
});

describe("text action", () => {
  test("opens the text box, types trusted keys and returns the checked answer", async () => {
    const { host, factory } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    factory.latest?.answers.set(GlicMessage.BEGIN_ACTION, true);
    factory.latest?.answers.set(GlicMessage.SUBMIT_AND_READ, {
      text: "ok",
      links: [
        {
          title: "t",
          url: "https://u"
        }
      ]
    });
    const answer = await host.runAction("hi");
    assert.equal(factory.latest?.devTools.length, KEY_EVENTS_FOR_HI);
    assert.equal(answer.text, "ok");
    assert.equal(answer.links[0]?.url, "https://u");
  });

  test("fails when the text box does not open", async () => {
    const { host, factory } = setup({ saved: [cookie("SID")] });
    await host.warmUp();
    factory.latest?.answers.set(GlicMessage.BEGIN_ACTION, false);
    await assert.rejects(host.runAction("hi"), /text box/);
  });
});
