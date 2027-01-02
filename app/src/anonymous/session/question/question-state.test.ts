import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DownlinkKind } from "@/anonymous/session/downlink-events.ts";
import {
  canBeRepeated,
  NO_QUESTION,
  type Question,
  type QuestionEvent,
  QuestionEventKind,
  QuestionKind,
  step
} from "@/anonymous/session/question/question-state.ts";
import { walkStates } from "@/lib/state-walk.ts";

const REPLIES = ["1", "2"];
const REPEATED: QuestionEvent = { kind: QuestionEventKind.REPEATED };
const HEARD: QuestionEvent[] = [
  ...Object.values(DownlinkKind)
    .filter(said => said !== DownlinkKind.GENERATION)
    .map(said => ({
      kind: QuestionEventKind.HEARD,
      said
    })),
  ...REPLIES.map(reply => ({
    kind: QuestionEventKind.HEARD,
    said: DownlinkKind.GENERATION,
    reply
  }))
];

function saidIn(event: QuestionEvent) {
  return event.kind === QuestionEventKind.HEARD ? event.said : undefined;
}

function after(...heard: readonly (DownlinkKind | { reply: string })[]) {
  let state: Question = NO_QUESTION;
  for (const each of heard) {
    const event: QuestionEvent =
      typeof each === "string"
        ? {
            kind: QuestionEventKind.HEARD,
            said: each
          }
        : {
            kind: QuestionEventKind.HEARD,
            said: DownlinkKind.GENERATION,
            ...each
          };
    state = step({
      state,
      event
    });
  }

  return state.kind;
}

// It is asked again only while it can be
const { states, steps } = walkStates({
  starts: [NO_QUESTION],
  moves: [...HEARD, REPEATED],
  next({ state, move }) {
    const isGivenUp = move === REPEATED && !canBeRepeated(state);
    return isGivenUp
      ? state
      : step({
          state,
          event: move
        });
  },
  nameOf: state => JSON.stringify(state)
});

describe("a question, from every state with every event", () => {
  it("reaches every kind of state, and never asks for ever", () => {
    assert.deepEqual(new Set(states.map(({ kind }) => kind)), new Set(Object.values(QuestionKind)));
    assert.ok(states.some(state => state.kind !== QuestionKind.NONE && !canBeRepeated(state)));
  });

  it("begins with the person's words alone, and ends with the end of an answer alone", () => {
    for (const { state, move, next } of steps) {
      const hasBegun = state.kind === QuestionKind.NONE && next.kind !== QuestionKind.NONE;
      const hasEnded = state.kind !== QuestionKind.NONE && next.kind === QuestionKind.NONE;
      if (hasBegun) {
        assert.equal(saidIn(move), DownlinkKind.USER_TEXT);
      }

      if (hasEnded) {
        assert.equal(state.kind, QuestionKind.ANSWERING);
        assert.ok(saidIn(move) === DownlinkKind.COMPLETE || saidIn(move) === DownlinkKind.INTERRUPTED);
      }
    }
  });

  it("counts anew for the next question", () => {
    for (const state of states.filter(({ kind }) => kind === QuestionKind.NONE)) {
      assert.equal(state.repeats, 0);
    }
  });
});

describe("a question that Gemini looks something up for", () => {
  const announced = [
    DownlinkKind.USER_TEXT,
    { reply: "1" },
    DownlinkKind.MODEL_TEXT,
    DownlinkKind.LOOKUP,
    DownlinkKind.MODEL_TEXT,
    DownlinkKind.COMPLETE
  ];

  it("still waits for its answer once Gemini has said that it looks", () => {
    assert.equal(after(...announced), QuestionKind.LOOKING_UP);
  });

  it("is not answered by the same reply being named again", () => {
    assert.equal(after(...announced, { reply: "1" }, DownlinkKind.COMPLETE), QuestionKind.LOOKING_UP);
  });

  it("outlasts a sound that cuts in, and is answered by the next reply", () => {
    const answering = [...announced, DownlinkKind.INTERRUPTED, { reply: "2" }, DownlinkKind.MODEL_TEXT];
    assert.equal(after(...answering), QuestionKind.ANSWERING);
    assert.equal(after(...answering, DownlinkKind.COMPLETE), QuestionKind.NONE);
  });
});
