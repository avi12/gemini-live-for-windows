import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import { walkStates } from "@/lib/state-walk.ts";
import type { Session, SessionEvent } from "@/pill/session/state/session.ts";
import {
  engineOf,
  FIRST_SESSION,
  isBehind,
  isListening,
  isLive,
  SessionEventKind,
  SessionKind,
  startingOf,
  stepSession,
  wordsOf
} from "@/pill/session/state/session.ts";
import { createFakeEngine } from "@/pill/testing/fake-engine.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";

// Every state the conversation can be in, with everything that can happen on each

const ENGINE_KINDS = [EngineKind.ANONYMOUS, EngineKind.GOOGLE] as const;
const ENGINES = ENGINE_KINDS.map(kind => {
  const { engine } = createFakeEngine({
    kind,
    monitor: PRIMARY
  });
  return engine;
});

const EVENTS: SessionEvent[] = [
  ...[PRIMARY, SECONDARY].flatMap(monitor =>
    [SessionEventKind.BRING_UP, SessionEventKind.REPLACE, SessionEventKind.SHARE].map(kind => ({
      kind,
      monitor
    }))
  ),
  { kind: SessionEventKind.PUT_AWAY },
  { kind: SessionEventKind.CONNECTED },
  { kind: SessionEventKind.RENEW },
  { kind: SessionEventKind.KEY_ASKED },
  { kind: SessionEventKind.SETUP_LEFT },
  ...ENGINES.map(engine => ({
    kind: SessionEventKind.MADE,
    engine
  })),
  ...[LiveStatus.LISTENING, LiveStatus.RECONNECTING].map(status => ({
    kind: SessionEventKind.SAID,
    status
  })),
  ...ENGINE_KINDS.flatMap(ranOn =>
    [LiveStatus.STOPPED, LiveStatus.NEEDS_SETUP, LiveStatus.NEEDS_SIGN_IN].map(status => ({
      kind: SessionEventKind.STOP,
      ranOn,
      words: {
        status,
        detail: "why"
      }
    }))
  )
];

const { states: SESSIONS, steps: STEPS } = walkStates({
  starts: [FIRST_SESSION],
  moves: EVENTS,
  next: ({ state, move }) =>
    stepSession({
      session: state,
      event: move
    })
});

function after({ session, event }: { session: Session; event: SessionEvent }) {
  return stepSession({
    session,
    event
  });
}

describe("the conversation, from every state with every event", () => {
  it("reaches every kind", () => {
    assert.deepEqual(new Set(SESSIONS.map(({ kind }) => kind)), new Set(Object.values(SessionKind)));
  });

  it("never goes from one conversation straight to another: the last one is let go in between", () => {
    for (const { state, move, next } of STEPS) {
      const last = engineOf(state);
      const engine = engineOf(next);
      const isSwapped = last !== undefined && engine !== undefined && last !== engine;
      assert.ok(!isSwapped, move.kind);
    }
  });

  it("gets a conversation only while one is being started", () => {
    for (const { state, next } of STEPS) {
      const isGained = engineOf(state) === undefined && engineOf(next) !== undefined;
      if (isGained) {
        assert.equal(state.kind, SessionKind.STARTING);
      }
    }
  });

  it("stays one and the same start until it leaves it, on the display asked for last", () => {
    for (const { state, move, next } of STEPS) {
      const last = startingOf(state);
      const starting = startingOf(next);
      const isGoingOn = last !== undefined && starting !== undefined;
      if (isGoingOn) {
        assert.equal(starting.start, last.start, move.kind);
        assert.equal(starting.monitor, move.kind === SessionEventKind.SHARE ? move.monitor : last.monitor);
      }
    }
  });

  it("is another start each time, also on the same display", () => {
    const [once, again] = [1, 2].map(() =>
      startingOf(
        after({
          session: FIRST_SESSION,
          event: {
            kind: SessionEventKind.BRING_UP,
            monitor: PRIMARY
          }
        })
      )
    );
    assert.notEqual(once?.start, again?.start);
  });

  it("listens once it is connected, unless the engine said otherwise on the way", () => {
    for (const { state, move, next } of STEPS) {
      const isConnected = state.kind === SessionKind.RUNNING && move.kind === SessionEventKind.CONNECTED;
      if (isConnected) {
        const isConnecting = state.status === LiveStatus.CONNECTING;
        assert.equal(wordsOf(next).status, isConnecting ? LiveStatus.LISTENING : state.status);
      }
    }
  });

  it("says it listens only while a conversation does, or as it fades out", () => {
    for (const session of SESSIONS) {
      const isSaid = wordsOf(session).status === LiveStatus.LISTENING;
      const isFading = session.kind === SessionKind.AWAY;
      assert.ok(!isSaid || isListening(session) || isFading, JSON.stringify(session));
    }
  });

  it("can be put away and brought up from everywhere, and is live then", () => {
    for (const session of SESSIONS) {
      const away = after({
        session,
        event: {
          kind: SessionEventKind.PUT_AWAY
        }
      });
      assert.equal(away.kind, SessionKind.AWAY);
      assert.deepEqual(wordsOf(away), wordsOf(session));
      for (const from of [away, session]) {
        const broughtUp = after({
          session: from,
          event: {
            kind: SessionEventKind.BRING_UP,
            monitor: PRIMARY
          }
        });
        assert.equal(isLive(broughtUp), true);
      }
    }
  });

  it("stays away whatever comes late, until it is brought up", () => {
    for (const { state, move, next } of STEPS) {
      const isLeftAway = state.kind === SessionKind.AWAY && move.kind !== SessionEventKind.BRING_UP;
      if (isLeftAway) {
        assert.equal(next, state);
      }
    }
  });

  it("asks for nothing once the setup is left, and never loses why there is no conversation", () => {
    for (const session of SESSIONS) {
      const { status, detail } = wordsOf(
        after({
          session,
          event: {
            kind: SessionEventKind.SETUP_LEFT
          }
        })
      );
      const isAsking = status === LiveStatus.NEEDS_SETUP || status === LiveStatus.NEEDS_SIGN_IN;
      assert.ok(!isAsking || session.kind === SessionKind.AWAY, JSON.stringify(session));
      assert.equal(detail, wordsOf(session).detail);
    }
  });

  it("is behind once another engine is asked for or it is renewed, and never once it starts again", () => {
    for (const session of SESSIONS) {
      const isUp = session.kind === SessionKind.RUNNING || session.kind === SessionKind.STOPPED;
      const renewed = after({
        session,
        event: {
          kind: SessionEventKind.RENEW
        }
      });
      for (const engine of ENGINE_KINDS) {
        assert.equal(
          isBehind({
            session: renewed,
            engine
          }),
          isUp
        );
        const replaced = after({
          session: renewed,
          event: {
            kind: SessionEventKind.REPLACE,
            monitor: PRIMARY
          }
        });
        assert.equal(
          isBehind({
            session: replaced,
            engine
          }),
          false
        );
      }

      const asks = ENGINE_KINDS.filter(
        engine =>
          !isBehind({
            session,
            engine
          })
      );
      assert.ok(!isUp || asks.length <= 1, JSON.stringify(session));
    }
  });
});
