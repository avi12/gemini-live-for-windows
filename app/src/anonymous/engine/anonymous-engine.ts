import { type Dialogue, type DialogueEvent, DialogueEventKind, SILENCE, step } from "@/anonymous/engine/dialogue.ts";
import {
  type AnonymousListeners,
  type AnonymousSessionDeps,
  createAnonymousSession
} from "@/anonymous/session/anonymous-session.ts";
import type { VoiceSample } from "@/anonymous/speech/reply-voice.ts";
import { EngineKind, type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { createEmitter } from "@/lib/emitter.ts";
import { type Emit, subscribeAudio } from "@/live/engine/api-key-engine.ts";
import { createSessionEngine } from "@/live/engine/session-engine.ts";
import { createFrameLoop } from "@/live/frames/frame-loop.ts";
import { createFrameSender } from "@/live/frames/frame-sender.ts";
import type { AudioDuplex, LogSink, ScreenSource } from "@/live/ports.ts";

export interface AnonymousEngineDeps {
  readonly monitor: Monitor;
  readonly audio: AudioDuplex;
  readonly screen: ScreenSource;
  readonly log: LogSink;
  // Which of the pill's engines this is: Google's own runs on the same connection, with the account
  readonly kind?: EngineKind;
  readonly now?: () => number;
  // The chosen voice's id; null is the voice Live itself speaks in
  readonly voice?: () => string | null;
  // Everything about the wire, for tests: fetch, token provider, decoder, clock
  readonly session?: Partial<Omit<AnonymousSessionDeps, "listeners" | "log" | "voice">>;
}

// The server sends the user's transcript whole and revises it, while Gemini's comes in fragments
function buildListeners({ audio, emit, goOnAnew }: { audio: AudioDuplex; emit: Emit; goOnAnew: () => void }) {
  let dialogue: Dialogue = SILENCE;
  function hear(event: DialogueEvent) {
    dialogue = step({
      state: dialogue,
      event
    });
  }

  return {
    onAudio: pcm16 => audio.play(pcm16),
    onFlush: () => audio.flush(),
    onUserText({ text, isFinal }) {
      hear({
        kind: DialogueEventKind.USER,
        isFinal
      });
      const said = {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: dialogue.userUtterance,
        text: text.trim(),
        isUser: true
      };
      emit(
        isFinal
          ? {
              ...said,
              isFinal
            }
          : said
      );
    },
    onModelText({ text, isFirst }) {
      hear({
        kind: DialogueEventKind.GEMINI,
        text,
        isFirst
      });
      emit({
        kind: LiveEventKind.TRANSCRIPT,
        utterance: dialogue.geminiUtterance,
        text: dialogue.answer.trim(),
        isUser: false
      });
    },
    onTakenOver({ isAskedAgain }) {
      hear({ kind: isAskedAgain ? DialogueEventKind.ASKED_AGAIN : DialogueEventKind.TAKEN_OVER });
      goOnAnew();
    },
    onClosed: reason =>
      emit({
        kind: LiveEventKind.ENDED,
        reason
      })
  } satisfies AnonymousListeners;
}

/**
 * The no-account engine: mic and screen up, Gemini's voice down, over Google's own WebChannel with
 * no key, account or browser. The wire has no voice field, so a chosen voice says the reply's words
 * through Gemini's speech service, and can change in the middle of a conversation. It ends with an
 * AnonymousFailure as the reason, so the pill can word each one.
 */
export function createAnonymousEngine({
  kind = EngineKind.ANONYMOUS,
  now = Date.now,
  voice = () => null,
  session: wire = {},
  ...deps
}: AnonymousEngineDeps) {
  const { audio, screen, monitor, log } = deps;
  const events = createEmitter<LiveEvent>();
  const takeOvers = createEmitter<void>();
  const session = createAnonymousSession({
    ...wire,
    now,
    log,
    voice,
    listeners: buildListeners({
      audio,
      emit: events.emit,
      goOnAnew() {
        frameLoop.showAnew();
        takeOvers.emit();
      }
    })
  });
  const frames = createFrameSender({
    source: screen,
    monitor,
    send: jpeg => session.sendFrame(jpeg),
    now,
    log
  });
  const frameLoop = createFrameLoop(frames);
  const unsubscribes = subscribeAudio({
    audio,
    sendAudio: pcm16 => session.sendAudio(pcm16),
    emit: events.emit
  });

  return {
    engine: createSessionEngine({
      kind,
      audio,
      events,
      session,
      frames,
      frameLoop,
      unsubscribes
    }),
    playSample: (sample: VoiceSample) => session.playSample(sample),
    stopSample: (sample: VoiceSample) => session.stopSample(sample),
    // Another connection goes on with the conversation: whatever the last one left unfinished stays so
    onTakenOver: takeOvers.subscribe,
    conversationId: () => session.conversationId,
    continueIn: (id: string) => session.continueIn(id)
  };
}
