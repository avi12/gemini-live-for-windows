import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  type Dialogue,
  type DialogueEvent,
  DialogueEventKind,
  SILENCE,
  step,
  UserTurn
} from "@/anonymous/engine/dialogue.ts";
import { walkStates } from "@/lib/state-walk.ts";

const PARTIAL: DialogueEvent = {
  kind: DialogueEventKind.USER,
  isFinal: false
};
const FINAL: DialogueEvent = {
  kind: DialogueEventKind.USER,
  isFinal: true
};
const TAKEN_OVER: DialogueEvent = { kind: DialogueEventKind.TAKEN_OVER };
const ASKED_AGAIN: DialogueEvent = { kind: DialogueEventKind.ASKED_AGAIN };

function gemini({ text, isFirst = false }: { text: string; isFirst?: boolean }) {
  return {
    kind: DialogueEventKind.GEMINI,
    text,
    isFirst
  };
}

function hear(...events: readonly DialogueEvent[]) {
  let dialogue: Dialogue = SILENCE;
  for (const event of events) {
    dialogue = step({
      state: dialogue,
      event
    });
  }

  return dialogue;
}

const { states, steps } = walkStates({
  starts: [SILENCE],
  moves: [
    PARTIAL,
    FINAL,
    gemini({
      text: ".",
      isFirst: true
    }),
    gemini({ text: "." }),
    TAKEN_OVER,
    ASKED_AGAIN
  ],
  next: ({ state, move }) =>
    step({
      state,
      event: move
    }),
  // The words and the count of the utterances never stop growing
  nameOf: ({ userTurn, isAnswerDue }) => `${userTurn} ${isAnswerDue}`
});

describe("who is saying what, from every state with every event", () => {
  it("reaches every turn of the user's", () => {
    assert.deepEqual([...new Set(states.map(({ userTurn }) => userTurn))].sort(), Object.values(UserTurn).sort());
  });

  it("never touches Gemini's words for what the user says", () => {
    for (const { state, move, next } of steps) {
      if (move.kind === DialogueEventKind.USER) {
        assert.equal(next.answer, state.answer);
      }
    }
  });

  it("counts an utterance as new only for the side that speaks, and never gives one to both", () => {
    for (const { state, move, next } of steps) {
      const isUserNew = next.userUtterance !== state.userUtterance;
      const isGeminiNew = next.geminiUtterance !== state.geminiUtterance;
      assert.ok(!isUserNew || move.kind === DialogueEventKind.USER);
      assert.ok(!isGeminiNew || move.kind === DialogueEventKind.GEMINI);

      const latest = Math.max(state.userUtterance, state.geminiUtterance);
      assert.ok(!isUserNew || next.userUtterance > latest);
      assert.ok(!isGeminiNew || next.geminiUtterance > latest);
    }
  });

  it("goes on with no utterance of the last connection once another took over", () => {
    for (const { state } of steps.filter(({ move }) => move === TAKEN_OVER)) {
      const taken = step({
        state,
        event: TAKEN_OVER
      });
      const heard = step({
        state: taken,
        event: FINAL
      });
      assert.notEqual(heard.userUtterance, state.userUtterance);

      const answered = step({
        state: taken,
        event: gemini({
          text: "Rome.",
          isFirst: true
        })
      });
      assert.notEqual(answered.geminiUtterance, state.geminiUtterance);
      assert.equal(answered.answer, "Rome.");
    }
  });

  it("starts Gemini's words anew only with a reply, and only when one is due", () => {
    for (const { state, move, next } of steps) {
      if (move.kind !== DialogueEventKind.GEMINI) {
        continue;
      }

      const isAnew = move.isFirst && state.isAnswerDue;
      assert.equal(next.answer, isAnew ? move.text : `${state.answer}${move.text}`);
    }
  });
});

describe("a conversation in order", () => {
  it("answers each thing the user says with an utterance of its own", () => {
    const { answer } = hear(
      PARTIAL,
      FINAL,
      gemini({
        text: "Paris.",
        isFirst: true
      }),
      PARTIAL,
      FINAL,
      gemini({
        text: "Rome, ",
        isFirst: true
      }),
      gemini({ text: "I think." })
    );
    assert.equal(answer, "Rome, I think.");
  });

  it("takes a late final version for what was said before, not for something new", () => {
    const { answer } = hear(
      PARTIAL,
      gemini({
        text: "Let me check. ",
        isFirst: true
      }),
      FINAL,
      gemini({
        text: "It is sunny.",
        isFirst: true
      })
    );
    assert.equal(answer, "Let me check. It is sunny.");
  });

  it("takes words that are spoken over Gemini for something new, final or not", () => {
    const { answer } = hear(
      PARTIAL,
      gemini({
        text: "Once upon a time",
        isFirst: true
      }),
      PARTIAL,
      gemini({
        text: "Sure.",
        isFirst: true
      })
    );
    assert.equal(answer, "Sure.");
  });
});
