import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { MIC_BYTES_PER_MS, MS_PER_SECOND } from "@/anonymous/session/constants.ts";
import { createQuestionAudio } from "@/anonymous/session/question/question-audio.ts";

const SECOND_BYTES = MS_PER_SECOND * MIC_BYTES_PER_MS;
const LONG_SPEECH_SECONDS = 40;
const MOST_SECONDS = 30;
const QUIET = 0;
const LOUD = 9;

// Seconds of sound, each told by its number
function createMicrophone() {
  const audio = createQuestionAudio();

  function hear(...seconds: readonly number[]) {
    for (const second of seconds) {
      audio.add(new Uint8Array(SECOND_BYTES).fill(second));
    }
  }

  return {
    audio,
    hear,
    kept: () => audio.chunks.map(([second]) => second)
  };
}

describe("the sound of a question", () => {
  it("begins before its first words were written down, and leaves out what came after the last", () => {
    const { audio, hear, kept } = createMicrophone();
    hear(1, 2, 3, 4);
    audio.onWords({ isFinal: false });
    hear(5);
    audio.onWords({ isFinal: true });
    hear(6, 7, 8);
    assert.deepEqual(kept(), [2, 3, 4, 5]);
  });

  it("goes on with what is said before the answer, without the pause between", () => {
    const { audio, hear, kept } = createMicrophone();
    hear(QUIET, LOUD, QUIET);
    audio.onWords({ isFinal: true });
    hear(QUIET, QUIET, QUIET, QUIET, LOUD);
    audio.onWords({ isFinal: true });
    // Of each pause, the second next to the words, where they may begin and end softly
    assert.deepEqual(kept(), [QUIET, LOUD, QUIET, QUIET, LOUD]);
  });

  it("keeps the pauses inside a sentence, and nothing of a silence", () => {
    const { audio, hear, kept } = createMicrophone();
    audio.onWords({ isFinal: false });
    hear(LOUD, QUIET, QUIET, LOUD);
    assert.deepEqual(kept(), [LOUD, QUIET, QUIET, LOUD]);

    const silent = createMicrophone();
    silent.hear(QUIET, QUIET);
    silent.audio.onWords({ isFinal: true });
    assert.ok(silent.kept().length <= 1);
  });

  it("is forgotten once answered, and the next one is not", () => {
    const { audio, hear, kept } = createMicrophone();
    hear(1);
    audio.onWords({ isFinal: true });
    audio.forget();
    hear(2);
    audio.onWords({ isFinal: false });
    assert.deepEqual(kept(), [2]);
  });

  it("never grows without end", () => {
    const { audio, hear, kept } = createMicrophone();
    audio.onWords({ isFinal: false });
    hear(...Array.from({ length: LONG_SPEECH_SECONDS }, (_, i) => i));
    assert.equal(kept().length, MOST_SECONDS);
    assert.equal(kept().at(-1), LONG_SPEECH_SECONDS - 1);
  });
});
