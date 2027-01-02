// How much of a reply was heard, as one state: what the reports to the server are made from. `step` says
// what every event makes of it, and is the only place that does.

export const PlaybackKind = {
  // No reply is named on this connection, so there is nothing the server could be told
  OFF: "off",
  SILENT: "silent",
  PLAYING: "playing"
} as const;

interface Playing {
  kind: typeof PlaybackKind.PLAYING;
  // The reply, by the server's own name for it
  generation: string;
  startedAt: number;
  receivedMs: number;
  // No more of it will come
  isComplete: boolean;
}

export type Playback =
  | { kind: typeof PlaybackKind.OFF }
  | {
      kind: typeof PlaybackKind.SILENT;
      generation: string;
    }
  | Playing;

export const PlaybackEventKind = {
  // The server names a new reply
  GENERATION: "generation",
  AUDIO: "audio",
  COMPLETE: "complete",
  // What was queued and not heard is gone, and more of the reply follows
  FLUSHED: "flushed",
  // Heard to its end, or cut off
  ENDED: "ended",
  // The connection it was reported on is gone
  STOP: "stop"
} as const;

// The server's own numbers for why a reply is over
export const EndReason = {
  FINISHED: 1,
  INTERRUPTED: 3
} as const;
export type EndReason = (typeof EndReason)[keyof typeof EndReason];

export type PlaybackEvent =
  | {
      kind: typeof PlaybackEventKind.GENERATION;
      id: string;
    }
  | {
      kind: typeof PlaybackEventKind.AUDIO;
      durationMs: number;
    }
  | {
      kind: typeof PlaybackEventKind.ENDED;
      reason: EndReason;
    }
  | {
      kind: typeof PlaybackEventKind.COMPLETE | typeof PlaybackEventKind.FLUSHED | typeof PlaybackEventKind.STOP;
    };

// The speaker plays in real time, so this is the time since it began, never past the audio received
export function positionOf({ playing, now }: { playing: Playing; now: number }) {
  return Math.min(now - playing.startedAt, playing.receivedMs);
}

function hear({ playback, durationMs, now }: { playback: Playback; durationMs: number; now: number }) {
  if (playback.kind === PlaybackKind.OFF) {
    return playback;
  }

  if (playback.kind === PlaybackKind.SILENT) {
    return {
      kind: PlaybackKind.PLAYING,
      generation: playback.generation,
      startedAt: now,
      receivedMs: durationMs,
      isComplete: false
    };
  }

  return {
    ...playback,
    // After a gap in the audio, playback goes on from where it ran dry
    startedAt: Math.max(playback.startedAt, now - playback.receivedMs),
    receivedMs: playback.receivedMs + durationMs
  };
}

export function step({ playback, event, now }: { playback: Playback; event: PlaybackEvent; now: number }) {
  const isPlaying = playback.kind === PlaybackKind.PLAYING;
  switch (event.kind) {
    case PlaybackEventKind.STOP:
      return { kind: PlaybackKind.OFF };
    case PlaybackEventKind.GENERATION:
      return isPlaying
        ? {
            ...playback,
            generation: event.id,
            isComplete: false
          }
        : {
            kind: PlaybackKind.SILENT,
            generation: event.id
          };
    case PlaybackEventKind.AUDIO:
      return hear({
        playback,
        durationMs: event.durationMs,
        now
      });
    case PlaybackEventKind.COMPLETE:
      return isPlaying
        ? {
            ...playback,
            isComplete: true
          }
        : playback;
    case PlaybackEventKind.FLUSHED:
      return isPlaying
        ? {
            ...playback,
            receivedMs: positionOf({
              playing: playback,
              now
            }),
            isComplete: false
          }
        : playback;
    case PlaybackEventKind.ENDED:
      return isPlaying
        ? {
            kind: PlaybackKind.SILENT,
            generation: playback.generation
          }
        : playback;
    default:
      return playback;
  }
}
