import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { walkStates } from "@/lib/state-walk.ts";

import { HostEventKind, HostKind, isOver, sessionOf, step } from "./audio-host-state.ts";
import type { HostEvent, HostState } from "./audio-host-state.ts";

// Every state that any events can lead to, with every event on each. Sessions are told apart by name.

const SESSIONS = ["speakers", "headset"];
const EVENTS: HostEvent<string>[] = [
  { kind: HostEventKind.OPEN },
  ...SESSIONS.map(session => ({
    kind: HostEventKind.OPENED,
    session
  })),
  ...SESSIONS.map(session => ({
    kind: HostEventKind.BROKE,
    session,
    message: "The headset was unplugged"
  })),
  { kind: HostEventKind.OPEN_FAILED },
  { kind: HostEventKind.CLOSE }
];

const { states: STATES, steps: STEPS } = walkStates<HostState<string>, HostEvent<string>>({
  starts: [{ kind: HostKind.SILENT }],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    })
});

describe("what the audio worker holds open, from every state with every event", () => {
  it("reaches every state", () => {
    assert.deepEqual([...new Set(STATES.map(({ kind }) => kind))].sort(), Object.values(HostKind).sort());
  });

  it("lets a session go only for one that is open, or at the end", () => {
    for (const { state, move, next } of STEPS) {
      const isLetGo = sessionOf(state) !== null && sessionOf(next) !== sessionOf(state);
      if (isLetGo) {
        const isReplaced = move.kind === HostEventKind.OPENED && sessionOf(next) === move.session;
        assert.ok(isReplaced || isOver(next), `${move.kind} from ${JSON.stringify(state)}`);
      }
    }
  });

  it("remembers what broke off, whatever opens meanwhile or fails to, until another graph is open", () => {
    for (const { state, move, next } of STEPS) {
      const broken = state.kind === HostKind.OPENING ? state.before : state;
      const isStillBroken = broken.kind === HostKind.BROKEN && !isOver(next) && move.kind !== HostEventKind.OPENED;
      if (isStillBroken) {
        assert.deepEqual(next.kind === HostKind.OPENING ? next.before : next, broken);
      }
    }
  });

  it("takes no break for its own of a graph that is not held", () => {
    for (const { state, move, next } of STEPS) {
      const isOfAnother = move.kind === HostEventKind.BROKE && move.session !== sessionOf(state);
      if (isOfAnother) {
        assert.equal(next, state);
      }
    }
  });

  it("holds no session, and takes none, once it was told to end", () => {
    for (const { state, next } of STEPS) {
      if (isOver(state)) {
        assert.equal(sessionOf(state), null);
        assert.ok(isOver(next));
      }
    }
  });

  it("ends at once, or with the graph that was opening, opened or not", () => {
    for (const { state, move, next } of STEPS) {
      const isToldToEnd = move.kind === HostEventKind.CLOSE;
      const isGraphOnItsWay = state.kind === HostKind.OPENING || state.kind === HostKind.CLOSING;
      if (isToldToEnd) {
        assert.equal(next.kind, isGraphOnItsWay ? HostKind.CLOSING : HostKind.CLOSED);
      }

      const isAnswer = move.kind === HostEventKind.OPENED || move.kind === HostEventKind.OPEN_FAILED;
      const isEndWaiting = state.kind === HostKind.CLOSING && isAnswer;
      if (isEndWaiting) {
        assert.equal(next.kind, HostKind.CLOSED);
      }
    }
  });
});
