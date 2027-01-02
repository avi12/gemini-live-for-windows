import { MICROS_PER_MS, MS_PER_SECOND, NANOS_PER_MS, REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import {
  EndReason,
  type Playback,
  type PlaybackEvent,
  PlaybackEventKind,
  PlaybackKind,
  positionOf,
  step
} from "@/anonymous/session/playback/playback-state.ts";
import { type Change, createMachine } from "@/lib/state/machine.ts";

const REPORT_INTERVAL_MS = 1000;

// The slot of the report each kind is sent in
const ReportSlot = {
  STARTED: 0,
  ENDED: 1,
  PROGRESS: 3,
  RUNNING: 6
} as const;
type ReportSlot = (typeof ReportSlot)[keyof typeof ReportSlot];

const MICROS_SLOT = 2;
const POSITION_SLOT = 4;
const GENERATION_SLOT = 5;

interface Report {
  readonly slot: ReportSlot;
  readonly value?: readonly unknown[];
  readonly positionMs?: number | undefined;
}

/**
 * Tells the server how much of a reply was heard, as the Gemini page does: when playback starts,
 * every second while it runs, and when it finishes or is cut off.
 */
export function createPlaybackReports({
  now,
  send
}: {
  now: () => number;
  send: (report: readonly unknown[]) => void;
}) {
  const openedAt = now();
  const machine = createMachine<Playback, PlaybackEvent>({
    initial: {
      kind: PlaybackKind.OFF
    },
    step: ({ state, event }) =>
      step({
        playback: state,
        event,
        now: now()
      }),
    // The clock of the reports runs for as long as something plays
    stayOf: ({ kind }) => kind,
    follow
  });

  function report({ slot, value = [], positionMs: atMs }: Report) {
    const playback = machine.state;
    if (playback.kind === PlaybackKind.OFF) {
      return;
    }

    const message: unknown[] = Array.from({ length: ReportSlot.RUNNING }, () => null);
    message[slot] = value;
    message[MICROS_SLOT] = String(Math.max(0, Math.round((now() - openedAt) * MICROS_PER_MS)));
    message[GENERATION_SLOT] = playback.generation;

    if (atMs !== undefined) {
      // A message holding one Duration, so the pair sits one level down
      message[POSITION_SLOT] = [[Math.floor(atMs / MS_PER_SECOND), Math.floor((atMs % MS_PER_SECOND) * NANOS_PER_MS)]];
    }

    send(message);
  }

  function positionIn(playback: Playback) {
    return playback.kind === PlaybackKind.PLAYING
      ? positionOf({
          playing: playback,
          now: now()
        })
      : undefined;
  }

  function follow({ last, state, event, signal }: Change<Playback, PlaybackEvent>) {
    if (event.kind === PlaybackEventKind.ENDED) {
      report({
        slot: ReportSlot.ENDED,
        value: [event.reason],
        positionMs: positionIn(last)
      });
    }

    const isStarted = state.kind === PlaybackKind.PLAYING && last.kind !== PlaybackKind.PLAYING;
    if (isStarted) {
      report({ slot: ReportSlot.STARTED });
      report({
        slot: ReportSlot.RUNNING,
        positionMs: 0
      });
      startClock(signal);
    }
  }

  function startClock(signal: AbortSignal) {
    let timer = setTimeout(tick, REPORT_INTERVAL_MS);
    signal.addEventListener("abort", () => clearTimeout(timer));

    function tick() {
      const playback = machine.state;
      if (playback.kind !== PlaybackKind.PLAYING) {
        return;
      }

      const { receivedMs, isComplete } = playback;
      const positionMs = positionOf({
        playing: playback,
        now: now()
      });
      const isAllHeard = isComplete && positionMs >= receivedMs;
      if (isAllHeard) {
        machine.send({
          kind: PlaybackEventKind.ENDED,
          reason: EndReason.FINISHED
        });
        return;
      }

      report({
        slot: ReportSlot.PROGRESS,
        positionMs
      });
      const delayMs = isComplete ? Math.min(receivedMs - positionMs, REPORT_INTERVAL_MS) : REPORT_INTERVAL_MS;
      timer = setTimeout(tick, delayMs);
    }
  }

  return {
    onGeneration: (id: string) =>
      machine.send({
        kind: PlaybackEventKind.GENERATION,
        id
      }),
    onAudio: (pcm16: Uint8Array) =>
      machine.send({
        kind: PlaybackEventKind.AUDIO,
        durationMs: pcm16.length / REPLY_BYTES_PER_MS
      }),
    onComplete: () => machine.send({ kind: PlaybackEventKind.COMPLETE }),
    onFlushed: () => machine.send({ kind: PlaybackEventKind.FLUSHED }),
    onInterrupted: () =>
      machine.send({
        kind: PlaybackEventKind.ENDED,
        reason: EndReason.INTERRUPTED
      }),
    // The connection is gone; what still plays is reported to nobody
    stop: () => machine.send({ kind: PlaybackEventKind.STOP })
  };
}
