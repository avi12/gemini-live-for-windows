import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  EndReason,
  type Playback,
  type PlaybackEvent,
  PlaybackEventKind,
  PlaybackKind,
  positionOf,
  step
} from "@/anonymous/session/playback/playback-state.ts";
import { walkStates } from "@/lib/state-walk.ts";

const OPENED_AT = 1000;
const CHUNK_MS = 200;
// Within the chunk, and long after it ran dry
const WAITS_MS = [CHUNK_MS / 2, CHUNK_MS * 2];

const EVENTS: PlaybackEvent[] = [
  ...["1", "2"].map(id => ({
    kind: PlaybackEventKind.GENERATION,
    id
  })),
  {
    kind: PlaybackEventKind.AUDIO,
    durationMs: CHUNK_MS
  },
  { kind: PlaybackEventKind.COMPLETE },
  { kind: PlaybackEventKind.FLUSHED },
  ...Object.values(EndReason).map(reason => ({
    kind: PlaybackEventKind.ENDED,
    reason
  })),
  { kind: PlaybackEventKind.STOP }
];

function nowIn({ playback, waitMs }: { playback: Playback; waitMs: number }) {
  return (playback.kind === PlaybackKind.PLAYING ? playback.startedAt : OPENED_AT) + waitMs;
}

const STARTS: Playback[] = [{ kind: PlaybackKind.OFF }];
const { states, steps } = walkStates({
  starts: STARTS,
  moves: EVENTS.flatMap(event =>
    WAITS_MS.map(waitMs => ({
      event,
      waitMs
    }))
  ),
  next: ({ state: playback, move: { event, waitMs } }) =>
    step({
      playback,
      event,
      now: nowIn({
        playback,
        waitMs
      })
    }),
  // The times never stop changing
  nameOf: playback =>
    JSON.stringify({
      ...playback,
      startedAt: 0,
      receivedMs: 0
    })
});

describe("how much of a reply was heard, from every state with every event", () => {
  it("reaches every kind of state", () => {
    assert.deepEqual([...new Set(states.map(({ kind }) => kind))].sort(), Object.values(PlaybackKind).sort());
  });

  it("plays only once a reply is named and its sound comes", () => {
    for (const { state, move, next } of steps) {
      const isStarted = next.kind === PlaybackKind.PLAYING && state.kind !== PlaybackKind.PLAYING;
      if (isStarted) {
        assert.equal(state.kind, PlaybackKind.SILENT);
        assert.equal(move.event.kind, PlaybackEventKind.AUDIO);
      }
    }
  });

  it("never says more was heard than came, and loses nothing heard", () => {
    for (const { state, move, next } of steps) {
      if (next.kind !== PlaybackKind.PLAYING) {
        continue;
      }

      const now = nowIn({
        playback: state,
        waitMs: move.waitMs
      });
      const position = positionOf({
        playing: next,
        now
      });
      const before =
        state.kind === PlaybackKind.PLAYING
          ? positionOf({
              playing: state,
              now
            })
          : 0;
      assert.ok(position <= next.receivedMs);
      assert.equal(position, before, JSON.stringify(move));
    }
  });

  it("awaits more of a reply that is new, or was flushed", () => {
    for (const { move, next } of steps) {
      const isMoreToCome =
        move.event.kind === PlaybackEventKind.GENERATION || move.event.kind === PlaybackEventKind.FLUSHED;
      if (isMoreToCome) {
        assert.ok(next.kind !== PlaybackKind.PLAYING || !next.isComplete);
      }
    }
  });

  it("has nothing to report on from the connection's end until the next one names a reply", () => {
    for (const { state, move, next } of steps) {
      if (move.event.kind === PlaybackEventKind.STOP) {
        assert.equal(next.kind, PlaybackKind.OFF);
      } else if (state.kind === PlaybackKind.OFF) {
        assert.equal(next.kind === PlaybackKind.OFF, move.event.kind !== PlaybackEventKind.GENERATION);
      }
    }
  });
});
