import { MIC_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { bytesToFloats, rmsOf } from "@/media/audio/signal/conversion/pcm.ts";

// The server's first words of an utterance come about a second after it began, and a short one comes as a
// whole some two seconds after, so the sound from before them is part of it
const BEFORE_FIRST_WORDS_MS = 3000;
// A question longer than this is asked again from later on
const MOST_MS = 30_000;
// Next to the loudest of an utterance, what is quieter than this is the room
const QUIET_SHARE = 0.1;
// Words begin and end softly
const SOFT_ENDS_MS = 200;

// The sound of up to so many milliseconds, the newest of it
function createReel(mostMs: number) {
  const mostBytes = mostMs * MIC_BYTES_PER_MS;
  let chunks: Uint8Array[] = [];
  let bytes = 0;

  function add(chunk: Uint8Array) {
    chunks.push(chunk);
    bytes += chunk.length;
    while (bytes > mostBytes) {
      bytes -= chunks.shift()?.length ?? bytes;
    }
  }

  return {
    add,
    takeAll() {
      const all = chunks;
      chunks = [];
      bytes = 0;
      return all;
    },
    get all() {
      return chunks;
    }
  };
}

function withoutQuietEnds(chunks: readonly Uint8Array[]) {
  const levels = chunks.map(chunk => rmsOf(bytesToFloats(chunk)));
  const quiet = Math.max(0, ...levels) * QUIET_SHARE;
  const softEnd = Math.ceil((SOFT_ENDS_MS * MIC_BYTES_PER_MS) / (chunks[0]?.length ?? 1));
  const first = levels.findIndex(level => level > quiet);
  const last = levels.findLastIndex(level => level > quiet);
  return chunks.slice(Math.max(0, first - softEnd), last + 1 + softEnd);
}

/**
 * The sound of a question: what the microphone heard while the person spoke, and not what it heard while
 * Gemini did. Everything they said before the answer is joined without the pauses, because the server
 * takes a pause for the end of a question, and what comes after it for an interruption.
 */
export function createQuestionAudio() {
  const before = createReel(BEFORE_FIRST_WORDS_MS);
  const said = createReel(MOST_MS);
  const utterance = createReel(MOST_MS);
  let isSpeaking = false;

  function move({ from, to }: { from: readonly Uint8Array[]; to: typeof said }) {
    for (const chunk of from) {
      to.add(chunk);
    }
  }

  return {
    add(pcm16: Uint8Array) {
      const reel = isSpeaking ? utterance : before;
      reel.add(pcm16);
    },
    /** The server wrote down what they said so far, or all of it. */
    onWords({ isFinal }: { isFinal: boolean }) {
      if (!isSpeaking) {
        move({
          from: before.takeAll(),
          to: utterance
        });
      }

      if (isFinal) {
        move({
          from: withoutQuietEnds(utterance.takeAll()),
          to: said
        });
      }

      isSpeaking = !isFinal;
    },
    /** It was answered. What is being said by now is the next one. */
    forget() {
      said.takeAll();
    },
    get isSpeaking() {
      return isSpeaking;
    },
    get chunks() {
      return [...said.all, ...withoutQuietEnds(utterance.all)];
    }
  };
}
