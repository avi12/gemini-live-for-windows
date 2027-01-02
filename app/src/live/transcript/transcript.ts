import { type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";

/**
 * Turns the session's transcript fragments into transcript events, each carrying the whole utterance so
 * far. Each side's words grow by themselves until the answer is over, whoever spoke last: the person's
 * are written down whenever the server has them, also in the middle of the answer. "There is no
 * guaranteed ordering", says `inputTranscription` on https://ai.google.dev/api/live.
 */
export function createTranscriptListeners(emit: (event: LiveEvent) => void) {
  let begun = 0;
  let asked = begin({ isUser: true });
  let answered = begin({ isUser: false });

  function begin({ isUser }: { isUser: boolean }) {
    const utterance = begun;
    begun += 1;
    return {
      utterance,
      isUser,
      text: ""
    };
  }

  function show({ utterance, isUser, text }: ReturnType<typeof begin>) {
    emit({
      kind: LiveEventKind.TRANSCRIPT,
      utterance,
      text: text.trim(),
      isUser
    });
  }

  return {
    onUserText(fragment: string) {
      asked.text += fragment;
      show(asked);
    },
    onModelText(fragment: string) {
      answered.text += fragment;
      show(answered);
    },
    onAnswerOver() {
      asked = begin({ isUser: true });
      answered = begin({ isUser: false });
    }
  };
}
