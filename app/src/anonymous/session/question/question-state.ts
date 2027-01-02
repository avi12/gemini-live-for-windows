import { DownlinkKind } from "@/anonymous/session/downlink-events.ts";

// What the person asked, from their first word to the end of Gemini's answer. With no account the server
// drops the connection whenever a turn is saved (error 1100, docs/live-transcript-wire.md), and a sound in
// the middle of an answer, or while Gemini looks something up, is enough to have it saved. So whether the
// question still waits for its answer decides if the next connection has to be asked again.

export const QuestionKind = {
  // Nothing is asked, or all of it was answered
  NONE: "none",
  ASKED: "asked",
  // Gemini said that it goes and looks, and the answer comes as another reply
  LOOKING_UP: "lookingUp",
  // Some of the answer's words came, but not its end
  ANSWERING: "answering"
} as const;
export type QuestionKind = (typeof QuestionKind)[keyof typeof QuestionKind];

export interface Question {
  readonly kind: QuestionKind;
  // How often it was asked again
  readonly repeats: number;
  // What the server calls the reply it is at, as it may name one more than once
  readonly reply: string | undefined;
}

export const QuestionEventKind = {
  HEARD: "heard",
  // The next connection is asked the same
  REPEATED: "repeated"
} as const;

export type QuestionEvent =
  | {
      readonly kind: typeof QuestionEventKind.HEARD;
      readonly said: DownlinkKind;
      // The reply that begins, when one does
      readonly reply?: string;
    }
  | { readonly kind: typeof QuestionEventKind.REPEATED };

export const NO_QUESTION: Question = {
  kind: QuestionKind.NONE,
  repeats: 0,
  reply: undefined
};

// In a room that is never quiet every answer would be cut off, and it would be asked for ever
const MOST_REPEATS = 2;

// The events not named leave a question as it is. What the person says before it is answered is part of it
const NEXT: Record<QuestionKind, Partial<Record<DownlinkKind, QuestionKind>>> = {
  [QuestionKind.NONE]: {
    [DownlinkKind.USER_TEXT]: QuestionKind.ASKED
  },
  [QuestionKind.ASKED]: {
    [DownlinkKind.MODEL_TEXT]: QuestionKind.ANSWERING,
    [DownlinkKind.LOOKUP]: QuestionKind.LOOKING_UP
  },
  // The words that announce it go on meanwhile, and end: only another reply brings the answer
  [QuestionKind.LOOKING_UP]: {},
  [QuestionKind.ANSWERING]: {
    [DownlinkKind.LOOKUP]: QuestionKind.LOOKING_UP,
    [DownlinkKind.COMPLETE]: QuestionKind.NONE,
    // They heard enough of it
    [DownlinkKind.INTERRUPTED]: QuestionKind.NONE
  }
};

export function canBeRepeated({ kind, repeats }: Question) {
  return kind !== QuestionKind.NONE && repeats < MOST_REPEATS;
}

export function step({ state, event }: { state: Question; event: QuestionEvent }) {
  if (event.kind === QuestionEventKind.REPEATED) {
    return {
      kind: QuestionKind.ASKED,
      repeats: state.repeats + 1,
      reply: undefined
    };
  }

  const { said, reply } = event;
  const isAnotherReply = said === DownlinkKind.GENERATION && reply !== state.reply;
  if (isAnotherReply) {
    return {
      ...state,
      reply,
      kind: state.kind === QuestionKind.LOOKING_UP ? QuestionKind.ASKED : state.kind
    };
  }

  const kind = NEXT[state.kind][said] ?? state.kind;
  return {
    ...state,
    kind,
    repeats: kind === QuestionKind.NONE ? 0 : state.repeats
  };
}
