/** One thing the person said. Its words are revised in place until they are final, so they are read late. */
export interface Utterance {
  text: string;
}

/** Who said what last, and when. */
export interface SpeechRecord {
  // What the person is saying: all of their words belong to it until the server says they are final,
  // whether Gemini speaks in between or not. None while the next words would be something new.
  open: Utterance | undefined;
  // What they said and the text path did not take, oldest first
  waiting: readonly Utterance[];
  lastGeminiLine: string;
  lastCaptionAt: number;
  lastGeminiCaptionAt: number;
}

export function createSpeechRecord() {
  const speech: SpeechRecord = {
    open: undefined,
    waiting: [],
    lastGeminiLine: "",
    lastCaptionAt: Number.NEGATIVE_INFINITY,
    lastGeminiCaptionAt: Number.NEGATIVE_INFINITY
  };
  return speech;
}

/** More of what the person was saying, or the first of something new. */
export function recordUserWords({
  speech,
  text,
  isFinal = false
}: {
  speech: SpeechRecord;
  text: string;
  isFinal?: boolean | undefined;
}) {
  const utterance = speech.open ?? { text };
  const isNew = utterance !== speech.open;
  if (isNew) {
    speech.waiting = [...speech.waiting, utterance];
  }

  utterance.text = text;
  speech.open = isFinal ? undefined : utterance;
}

/** Takes one to be answered by text, which is done once however it is revised. What was said before it is past. */
export function takeUtterance({ speech, utterance }: { speech: SpeechRecord; utterance: Utterance }) {
  speech.waiting = speech.waiting.slice(speech.waiting.indexOf(utterance) + 1);
}

/** The words a request is asked with. They are not revised after this: what the person says next is something new. */
export function closeUtterance({ speech, utterance }: { speech: SpeechRecord; utterance: Utterance }) {
  const isOpen = speech.open === utterance;
  if (isOpen) {
    speech.open = undefined;
  }

  return utterance.text;
}
