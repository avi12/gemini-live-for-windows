// Who is saying what, as the captions show it: an utterance of each side, which are kept apart because the
// final version of what the user said may come once Gemini has begun to answer. How the messages group into
// utterances: docs/live-transcript-wire.md, "How the messages group into utterances".

export const UserTurn = {
  // Nothing more of it is awaited: what the user says next is something new
  OVER: "over",
  // Each version takes the place of the one before, up to the final one
  OPEN: "open",
  // Gemini began before the final version came, which may still come
  ANSWERED: "answered"
} as const;
export type UserTurn = (typeof UserTurn)[keyof typeof UserTurn];

export interface Dialogue {
  // Gemini's utterance so far
  readonly answer: string;
  readonly userTurn: UserTurn;
  // Gemini's next reply is another utterance, as the user said something new since this one began. A reply
  // that follows one of its own, such as what a tool found, goes on in the same utterance
  readonly isAnswerDue: boolean;
  // Which utterance each side's latest words are of, counted over both sides
  readonly userUtterance: number;
  readonly geminiUtterance: number;
}

export const DialogueEventKind = {
  USER: "user",
  GEMINI: "gemini",
  // Another connection takes over, which knows nothing of what was said on the last: no words on it go on
  // with those before
  TAKEN_OVER: "takenOver",
  // Another connection takes over, and is asked again what the last one did not finish answering
  ASKED_AGAIN: "askedAgain"
} as const;

export type DialogueEvent =
  | {
      readonly kind: typeof DialogueEventKind.USER;
      readonly isFinal: boolean;
    }
  | {
      readonly kind: typeof DialogueEventKind.GEMINI;
      readonly text: string;
      // The first words of a reply
      readonly isFirst: boolean;
    }
  | { readonly kind: typeof DialogueEventKind.TAKEN_OVER | typeof DialogueEventKind.ASKED_AGAIN };

// Gemini's first utterance is there to go on with, as it may speak first
export const SILENCE: Dialogue = {
  answer: "",
  userTurn: UserTurn.OVER,
  isAnswerDue: false,
  userUtterance: 0,
  geminiUtterance: 0
};

function nextUtterance({ userUtterance, geminiUtterance }: Dialogue) {
  return Math.max(userUtterance, geminiUtterance) + 1;
}

function hearUser({ state, isFinal }: { state: Dialogue; isFinal: boolean }) {
  const { userTurn, userUtterance, isAnswerDue } = state;
  const isLateFinal = isFinal && userTurn === UserTurn.ANSWERED;
  const isSameUtterance = isLateFinal || userTurn === UserTurn.OPEN;
  return {
    ...state,
    userTurn: isFinal ? UserTurn.OVER : UserTurn.OPEN,
    isAnswerDue: isAnswerDue || !isSameUtterance,
    userUtterance: isSameUtterance ? userUtterance : nextUtterance(state)
  };
}

function hearGemini({ state, text, isFirst }: { state: Dialogue; text: string; isFirst: boolean }) {
  const { answer, userTurn, isAnswerDue, geminiUtterance } = state;
  const isNew = isFirst && isAnswerDue;
  return {
    ...state,
    answer: isNew ? text : `${answer}${text}`,
    userTurn: userTurn === UserTurn.OPEN ? UserTurn.ANSWERED : userTurn,
    isAnswerDue: isAnswerDue && !isNew,
    geminiUtterance: isNew ? nextUtterance(state) : geminiUtterance
  };
}

export function step({ state, event }: { state: Dialogue; event: DialogueEvent }) {
  switch (event.kind) {
    case DialogueEventKind.USER:
      return hearUser({
        state,
        isFinal: event.isFinal
      });
    case DialogueEventKind.GEMINI:
      return hearGemini({
        state,
        text: event.text,
        isFirst: event.isFirst
      });
    case DialogueEventKind.TAKEN_OVER:
      return {
        ...state,
        userTurn: UserTurn.OVER,
        isAnswerDue: true
      };
    // The same answer from its beginning, in the place of what there was of it. Someone still speaking goes
    // on with the same words
    case DialogueEventKind.ASKED_AGAIN:
      return {
        ...state,
        answer: state.isAnswerDue ? state.answer : "",
        userTurn: state.userTurn === UserTurn.OVER ? UserTurn.OVER : UserTurn.OPEN
      };
  }
}
