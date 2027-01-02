import { REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createReplyAudio } from "@/anonymous/speech/reply-audio.ts";
import { createReplyLines, type Line, type Reply, SoundKind } from "@/anonymous/speech/reply-voice/reply-lines.ts";
import {
  type Speaking,
  type SpeakingEvent,
  SpeakingEventKind,
  SpeakingKind,
  step
} from "@/anonymous/speech/reply-voice/speaking.ts";
import { createSpeechDecoder, type SpeechDecoderDeps } from "@/anonymous/speech/reply-voice/speech-decoder.ts";
import { createSentenceSplitter, type TimedText } from "@/anonymous/speech/sentences.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { type Change, createMachine } from "@/lib/state/machine.ts";
import type { LogSink } from "@/live/ports.ts";

// A sentence is asked for when this much is left to hear: enough to cover the request, and little
// enough that a newly chosen voice is heard within a sentence
const LEAD_MS = 1500;

interface SpokenText {
  readonly text: string;
  readonly voice: string;
}

// Live's own voice comes recorded: the speech service does not have it
interface Recording {
  readonly mp3: Uint8Array;
}

/** What a voice's sample is made of: words for the speech service to say, or a recording. */
export type VoiceSample = SpokenText | Recording;

export interface ReplyVoiceDeps extends SpeechDecoderDeps {
  readonly now: () => number;
  // The chosen voice's id, read for every sentence; null is the voice Live itself speaks in
  readonly voice: () => string | null;
  readonly log: LogSink;
  readonly onReplyPcm16: (pcm16: Uint8Array) => void;
  readonly onSamplePcm16: (pcm16: Uint8Array) => void;
  // What is queued on the speaker must go: a sample is about to be heard
  readonly onFlush: () => void;
  // Every sentence of a finished reply is on the speaker's queue
  readonly onComplete: () => void;
}

interface PendingSample {
  readonly content: VoiceSample;
  readonly resolve: () => void;
  readonly reject: (error: unknown) => void;
}

type Now = Speaking<PendingSample>;

function pause({ ms, signal }: { ms: number; signal: AbortSignal }) {
  return new Promise<void>(resolve => {
    const isNeeded = ms > 0 && !signal.aborted;
    if (!isNeeded) {
      resolve();
      return;
    }

    function finish() {
      clearTimeout(timer);
      signal.removeEventListener("abort", finish);
      resolve();
    }

    const timer = setTimeout(finish, ms);
    signal.addEventListener("abort", finish);
  });
}

/**
 * Speaks Live's replies in the chosen voice. Live has one voice and no field to ask for another, but
 * sends the words of its reply ahead of the sound: each sentence is said by Gemini's own speech service
 * instead, and a sentence that service cannot say is heard in Live's own sound. With no voice
 * chosen, Live's sound passes through untouched.
 */
export function createReplyVoice(deps: ReplyVoiceDeps) {
  const decoder = createSpeechDecoder(deps);
  const lines = createReplyLines(deps.now);
  const machine = createMachine<Now, SpeakingEvent<PendingSample>>({
    initial: {
      kind: SpeakingKind.IDLE
    },
    step,
    // One sample after another is another stay too
    stayOf: state => state,
    follow
  });
  // The reply that is coming in
  let reply: Reply | undefined;
  // When the speaker runs dry, on the clock
  let playsUntil = 0;

  function follow({ last, state, signal }: Change<Now, SpeakingEvent<PendingSample>>) {
    const isSilentNow = last.kind !== SpeakingKind.IDLE && state.kind === SpeakingKind.IDLE;
    if (isSilentNow && reply?.isComplete) {
      deps.onComplete();
    }

    if (state !== last) {
      void speakOn({
        state,
        signal
      });
    }
  }

  function queueOnClock(pcm16: Uint8Array) {
    playsUntil = Math.max(deps.now(), playsUntil) + pcm16.length / REPLY_BYTES_PER_MS;
  }

  function emitReply(pcm16: Uint8Array) {
    if (pcm16.length === 0) {
      return;
    }

    queueOnClock(pcm16);
    deps.onReplyPcm16(pcm16);
  }

  function emitSample(pcm16: Uint8Array) {
    queueOnClock(pcm16);
    deps.onSamplePcm16(pcm16);
  }

  // The speaker drops what it holds
  function flushSpeaker() {
    playsUntil = deps.now();
    deps.onFlush();
  }

  function currentReply() {
    if (reply) {
      return reply;
    }

    const isDirect = deps.voice() === null && machine.state.kind === SpeakingKind.IDLE;
    reply = {
      audio: createReplyAudio(),
      splitter: createSentenceSplitter(),
      sound: isDirect
        ? {
            kind: SoundKind.DIRECT,
            startsAt: Math.max(deps.now(), playsUntil)
          }
        : { kind: SoundKind.SPOKEN },
      isComplete: false
    };
    return reply;
  }

  // Once the speaker ran dry, what of a reply has not come yet is heard later than its place in the reply
  // says. A complete one has nothing to come
  function allowForStall(owner: Reply) {
    const { audio, sound, isComplete } = owner;
    const isComing = sound.kind === SoundKind.DIRECT && !isComplete;
    if (!isComing) {
      return;
    }

    const startsAt = Math.max(deps.now(), playsUntil) - audio.durationMs;
    lines.delay({
      reply: owner,
      fromMs: audio.durationMs,
      byMs: startsAt - sound.startsAt
    });
    sound.startsAt = startsAt;
  }

  async function sayLine({ line, signal }: { line: Line; signal: AbortSignal }) {
    const voice = deps.voice();
    // A reply that went straight through is said too, once a sample cut it off
    const canBeSpoken = voice !== null && line.reply.sound.kind !== SoundKind.OWN;
    let hasSpoken = false;
    if (canBeSpoken) {
      try {
        await decoder.say({
          text: line.sentence.text,
          voice,
          signal,
          emit(pcm16) {
            hasSpoken ||= pcm16.length > 0;
            emitReply(pcm16);
          }
        });
      } catch (error) {
        if (!signal.aborted) {
          line.reply.sound = { kind: SoundKind.OWN };
          deps.log(`voice ${voice} failed, using Live's own: ${errorMessage(error)}`);
        }
      }
    }

    const isOwnSoundNeeded = !hasSpoken && !signal.aborted;
    if (isOwnSoundNeeded) {
      emitReply(line.reply.audio.slice(line.sentence));
    }
  }

  async function saySample({ sample, signal }: { sample: PendingSample; signal: AbortSignal }) {
    const { content, resolve, reject } = sample;
    const hearing = {
      signal,
      emit: emitSample
    };
    try {
      await ("mp3" in content
        ? decoder.play({
            ...content,
            ...hearing
          })
        : decoder.say({
            ...content,
            ...hearing
          }));
      await pause({
        ms: playsUntil - deps.now(),
        signal
      });
      resolve();
    } catch (error) {
      // Another sample, a barge-in or the end took its place: nothing went wrong
      if (signal.aborted) {
        resolve();
        return;
      }

      reject(error);
    }
  }

  async function speakOn({ state, signal }: { state: Now; signal: AbortSignal }) {
    if (state.kind === SpeakingKind.IDLE) {
      return;
    }

    if (state.kind === SpeakingKind.SAMPLE) {
      const { sample } = state;
      await saySample({
        sample,
        signal
      });
      machine.send({
        kind: SpeakingEventKind.SAMPLE_SAID,
        sample
      });
      return;
    }

    for (let line = lines.next(); line && !signal.aborted; line = lines.next()) {
      await pause({
        ms: playsUntil - deps.now() - LEAD_MS,
        signal
      });

      if (!signal.aborted) {
        await sayLine({
          line,
          signal
        });
      }

      if (signal.aborted) {
        return;
      }

      line.endsAt = playsUntil;
    }

    // With no wait since the last look: a sentence that came in between would be left unsaid
    if (!signal.aborted) {
      machine.send({ kind: SpeakingEventKind.ALL_SAID });
    }
  }

  function addSentences({ owner, sentences }: { owner: Reply; sentences: readonly TimedText[] }) {
    if (sentences.length === 0) {
      return;
    }

    allowForStall(owner);
    const { sound } = owner;
    const startsAt = sound.kind === SoundKind.DIRECT ? sound.startsAt : undefined;
    lines.add(
      sentences.map(sentence => ({
        reply: owner,
        sentence,
        endsAt: startsAt === undefined ? undefined : startsAt + sentence.endMs
      }))
    );

    if (startsAt === undefined) {
      machine.send({ kind: SpeakingEventKind.SENTENCES });
    }
  }

  function endReply() {
    if (!reply) {
      return;
    }

    addSentences({
      owner: reply,
      sentences: reply.splitter.flush()
    });
  }

  function cut() {
    playsUntil = deps.now();
    lines.clear();
    reply = undefined;
    machine.send({ kind: SpeakingEventKind.CUT });
  }

  return {
    onAudio(pcm16: Uint8Array) {
      const owner = currentReply();
      allowForStall(owner);
      owner.audio.append(pcm16);

      if (owner.sound.kind === SoundKind.DIRECT) {
        emitReply(pcm16);
      }
    },
    onText(fragment: TimedText) {
      const owner = currentReply();
      addSentences({
        owner,
        sentences: owner.splitter.push(fragment)
      });
    },
    onGeneration() {
      endReply();
      reply = undefined;
    },
    onComplete() {
      endReply();

      if (reply) {
        reply.isComplete = true;
      }

      if (machine.state.kind === SpeakingKind.IDLE) {
        deps.onComplete();
      }
    },
    /** Barge-in: nothing more of the reply is said. */
    cut,
    /**
     * Says a sample now; the sentence it cuts into is then said again and the reply goes on. Resolves
     * once the sample has fallen silent.
     */
    playSample(content: VoiceSample) {
      if (reply) {
        allowForStall(reply);
      }

      lines.rewind();
      flushSpeaker();

      // The rest of it has to wait for the sample's end
      if (reply?.sound.kind === SoundKind.DIRECT) {
        reply.sound = { kind: SoundKind.SPOKEN };
      }

      const { promise, resolve, reject } = Promise.withResolvers<void>();
      machine.send({
        kind: SpeakingEventKind.PLAY_SAMPLE,
        sample: {
          content,
          resolve,
          reject
        }
      });
      return promise;
    },
    /**
     * Cuts this very sample short; a reply it had cut into goes on. The one being said may be somebody
     * else's by now, and that one goes on.
     */
    stopSample(content: VoiceSample) {
      const { state } = machine;
      const isMeant = state.kind === SpeakingKind.SAMPLE && state.sample.content === content;
      if (!isMeant) {
        return;
      }

      flushSpeaker();
      machine.send({ kind: SpeakingEventKind.STOP_SAMPLE });
    },
    async close() {
      cut();
      await decoder.free();
    }
  };
}
