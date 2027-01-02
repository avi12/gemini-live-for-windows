import { EngineKind, type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { createEmitter } from "@/lib/emitter.ts";
import { createLiveSession } from "@/live/api/live-session.ts";
import { connectWebSocket, type SocketConnector } from "@/live/api/socket.ts";
import { micLevel, speakerLevel } from "@/live/engine/level.ts";
import { createSessionEngine } from "@/live/engine/session-engine.ts";
import { createFrameLoop } from "@/live/frames/frame-loop.ts";
import { createFrameSender } from "@/live/frames/frame-sender.ts";
import type { AudioDuplex, LiveConfig, LogSink, ScreenSource } from "@/live/ports.ts";
import { createTranscriptListeners } from "@/live/transcript/transcript.ts";

interface ApiKeyEngineDeps {
  readonly config: LiveConfig;
  readonly monitor: Monitor;
  readonly audio: AudioDuplex;
  readonly screen: ScreenSource;
  readonly log: LogSink;
  readonly connect?: SocketConnector;
  readonly now?: () => number;
}

export type Emit = (event: LiveEvent) => void;

function buildSessionListeners({ audio, emit }: { audio: AudioDuplex; emit: Emit }) {
  return {
    ...createTranscriptListeners(emit),
    onAudio: (pcm16: Uint8Array) => audio.play(pcm16),
    onInterrupted: () => audio.flush(),
    onStatus: (status: string) =>
      emit({
        kind: LiveEventKind.STATUS,
        status
      }),
    onClosed: (reason: string) =>
      emit({
        kind: LiveEventKind.ENDED,
        reason
      })
  };
}

export function subscribeAudio({
  audio,
  sendAudio,
  emit
}: {
  audio: AudioDuplex;
  sendAudio: (pcm16: Uint8Array) => void;
  emit: Emit;
}) {
  return [
    audio.onMicChunk(sendAudio),
    audio.onMicLevel(rms =>
      emit({
        kind: LiveEventKind.LEVEL,
        rms: micLevel({
          rms,
          isMuted: audio.isMuted
        }),
        isUser: true
      })
    ),
    audio.onSpeakerLevel(rms =>
      emit({
        kind: LiveEventKind.LEVEL,
        rms: speakerLevel(rms),
        isUser: false
      })
    )
  ];
}

function assembleParts({
  config,
  monitor,
  audio,
  screen,
  log,
  connect,
  now,
  emit
}: Required<ApiKeyEngineDeps> & {
  emit: Emit;
}) {
  const session = createLiveSession({
    config,
    connect,
    log,
    listeners: buildSessionListeners({
      audio,
      emit
    })
  });
  const frames = createFrameSender({
    source: screen,
    monitor,
    send: session.sendFrame,
    now,
    log
  });
  return {
    session,
    frames,
    frameLoop: createFrameLoop(frames),
    unsubscribes: subscribeAudio({
      audio,
      sendAudio: session.sendAudio,
      emit
    })
  };
}

// The API-key engine: mic to Gemini, screen to Gemini, Gemini to speaker, over the public Live
// API. Mic chunks (every 40 ms) and screen stills (about 1/s) are two producers writing to the
// same socket, so listening, looking and talking all happen at once.
export function createApiKeyEngine({ connect = connectWebSocket, now = Date.now, ...deps }: ApiKeyEngineDeps) {
  const { audio } = deps;
  const events = createEmitter<LiveEvent>();
  const { session, frames, frameLoop, unsubscribes } = assembleParts({
    ...deps,
    connect,
    now,
    emit: events.emit
  });

  return createSessionEngine({
    kind: EngineKind.API_KEY,
    audio,
    events,
    session,
    frames,
    frameLoop,
    unsubscribes
  });
}
