import { type DownlinkEvent, DownlinkKind } from "@/anonymous/session/downlink-events.ts";
import { createQuestionAudio } from "@/anonymous/session/question/question-audio.ts";
import {
  canBeRepeated,
  NO_QUESTION,
  type Question,
  type QuestionEvent,
  QuestionEventKind,
  QuestionKind,
  step
} from "@/anonymous/session/question/question-state.ts";
import { createMachine } from "@/lib/state/machine.ts";

/** Keeps the question until it is answered, so that another connection can be asked it again. */
export function createUnansweredQuestion() {
  const audio = createQuestionAudio();
  // The words that come next are the repeated ones, which were shown when they were first said
  let isEcho = false;
  const question = createMachine<Question, QuestionEvent>({
    initial: NO_QUESTION,
    step,
    stayOf: ({ kind }) => kind,
    follow({ last, state }) {
      const isAnswered = last.kind !== QuestionKind.NONE && state.kind === QuestionKind.NONE;
      if (isAnswered) {
        audio.forget();
      }
    }
  });

  // Up to the final version of them, or to Gemini's answer should that never come
  function isEchoOf(event: DownlinkEvent) {
    const isStillEcho = isEcho && event.kind === DownlinkKind.USER_TEXT;
    const isEchoOver =
      event.kind === DownlinkKind.MODEL_TEXT || (event.kind === DownlinkKind.USER_TEXT && event.isFinal);
    if (isEchoOver) {
      isEcho = false;
    }

    return isStillEcho;
  }

  return {
    onSpoken: (pcm16: Uint8Array) => audio.add(pcm16),
    /** Answers whether the event says something that was not known: words asked again are not. */
    onHeard(event: DownlinkEvent) {
      question.send(
        event.kind === DownlinkKind.GENERATION
          ? {
              kind: QuestionEventKind.HEARD,
              said: event.kind,
              reply: event.id
            }
          : {
              kind: QuestionEventKind.HEARD,
              said: event.kind
            }
      );
      const isKnown = isEchoOf(event);
      const isNewWords = event.kind === DownlinkKind.USER_TEXT && !isKnown;
      if (isNewWords) {
        audio.onWords(event);
      }

      return !isKnown;
    },
    /** The sound to ask the next connection with; undefined when nothing waits for an answer. */
    askAgain() {
      if (!canBeRepeated(question.state)) {
        return undefined;
      }

      question.send({ kind: QuestionEventKind.REPEATED });
      // Someone in the middle of a sentence goes on with it, and its words with those shown
      isEcho = !audio.isSpeaking;
      return audio.chunks;
    }
  };
}
