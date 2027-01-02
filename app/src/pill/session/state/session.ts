import { LiveStatus } from "@/contracts/live-engine.ts";
import type { EngineKind, LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";

// The pill's conversation as one state. `stepSession` says what every event makes of it, and is the only
// place that does; `moveSession` (session-state.ts) applies it, with everything that goes with it.

export const SessionKind = {
  // Put away: it fades out with the words it last said
  AWAY: "away",
  // Up with no conversation yet: the last one is being let go, or the next one made
  STARTING: "starting",
  RUNNING: "running",
  // Up with no conversation, until the person does something about it
  STOPPED: "stopped"
} as const;

// What the pill says: its status, and why
interface Words {
  status: string;
  detail: string;
}

interface Starting {
  kind: typeof SessionKind.STARTING;
  // Tells this start from a later one, so what it waited for counts for no other
  start: symbol;
  // The display it is made on: the one asked for, or one picked since
  monitor: Monitor;
}

interface Running {
  kind: typeof SessionKind.RUNNING;
  engine: LiveEngine;
  status: string;
  // It has to start again on the same engine: a new key or account
  isOutdated: boolean;
}

interface Stopped {
  kind: typeof SessionKind.STOPPED;
  words: Words;
  // What it ran on, or would have: once the flow asks for another, it starts again
  ranOn: EngineKind;
  isOutdated: boolean;
}

export type Session =
  | {
      kind: typeof SessionKind.AWAY;
      words: Words;
    }
  | Starting
  | Running
  | Stopped;

export const SessionEventKind = {
  BRING_UP: "bringUp",
  PUT_AWAY: "putAway",
  // The flow asks for another conversation than this one
  REPLACE: "replace",
  // The same engine has to start again
  RENEW: "renew",
  // Gemini is to see another display
  SHARE: "share",
  // The engine is there, and connects
  MADE: "made",
  // It has connected, and listens unless it said otherwise on the way
  CONNECTED: "connected",
  // The engine says how it goes
  SAID: "said",
  // It ended, would not start, or something it needs is missing
  STOP: "stop",
  // The key card asks for a key
  KEY_ASKED: "keyAsked",
  // The connect card is left, and nothing was set up on it
  SETUP_LEFT: "setupLeft"
} as const;

type MonitorEventKind =
  | typeof SessionEventKind.BRING_UP
  | typeof SessionEventKind.REPLACE
  | typeof SessionEventKind.SHARE;

type PlainEventKind = Exclude<
  (typeof SessionEventKind)[keyof typeof SessionEventKind],
  MonitorEventKind | typeof SessionEventKind.MADE | typeof SessionEventKind.SAID | typeof SessionEventKind.STOP
>;

export type SessionEvent =
  | { kind: PlainEventKind }
  | {
      kind: MonitorEventKind;
      monitor: Monitor;
    }
  | {
      kind: typeof SessionEventKind.MADE;
      engine: LiveEngine;
    }
  | {
      kind: typeof SessionEventKind.SAID;
      status: string;
    }
  | {
      kind: typeof SessionEventKind.STOP;
      ranOn: EngineKind;
      words: Words;
    };

const NO_WORDS: Words = {
  status: "",
  detail: ""
};

// Nothing was ever started
export const FIRST_SESSION: Session = {
  kind: SessionKind.AWAY,
  words: NO_WORDS
};

export function wordsOf(session: Session) {
  switch (session.kind) {
    case SessionKind.STARTING:
      return {
        status: LiveStatus.CONNECTING,
        detail: ""
      };
    case SessionKind.RUNNING:
      return {
        status: session.status,
        detail: ""
      };
    default:
      return session.words;
  }
}

export function engineOf(session: Session) {
  return session.kind === SessionKind.RUNNING ? session.engine : undefined;
}

export function startingOf(session: Session) {
  return session.kind === SessionKind.STARTING ? session : undefined;
}

// A conversation runs or is on its way: between two of them the pill is as live as with one
export function isLive({ kind }: Session) {
  return kind === SessionKind.RUNNING || kind === SessionKind.STARTING;
}

export function isListening(session: Session) {
  return session.kind === SessionKind.RUNNING && session.status === LiveStatus.LISTENING;
}

// What is up was started for something else than is asked for now
export function isBehind({ session, engine }: { session: Session; engine: EngineKind }) {
  switch (session.kind) {
    case SessionKind.RUNNING:
      return session.isOutdated || session.engine.kind !== engine;
    case SessionKind.STOPPED:
      return session.isOutdated || session.ranOn !== engine;
    default:
      return false;
  }
}

function isAskingForSetup({ status }: Words) {
  return status === LiveStatus.NEEDS_SETUP || status === LiveStatus.NEEDS_SIGN_IN;
}

function starting({ monitor }: Pick<Starting, "monitor">) {
  const next: Session = {
    kind: SessionKind.STARTING,
    start: Symbol("start"),
    monitor
  };
  return next;
}

function stopped({ ranOn, words }: Pick<Stopped, "ranOn" | "words">) {
  const next: Session = {
    kind: SessionKind.STOPPED,
    words,
    ranOn,
    isOutdated: false
  };
  return next;
}

function stepStarting({ session, event }: { session: Starting; event: SessionEvent }) {
  switch (event.kind) {
    case SessionEventKind.SHARE:
      return {
        ...session,
        monitor: event.monitor
      };
    case SessionEventKind.MADE: {
      const next: Session = {
        kind: SessionKind.RUNNING,
        engine: event.engine,
        status: LiveStatus.CONNECTING,
        isOutdated: false
      };
      return next;
    }
    case SessionEventKind.STOP:
      return stopped(event);
    default:
      return session;
  }
}

function stepRunning({ session, event }: { session: Running; event: SessionEvent }) {
  switch (event.kind) {
    case SessionEventKind.CONNECTED: {
      const isConnecting = session.status === LiveStatus.CONNECTING;
      return {
        ...session,
        status: isConnecting ? LiveStatus.LISTENING : session.status
      };
    }
    case SessionEventKind.SAID:
      return {
        ...session,
        status: event.status
      };
    case SessionEventKind.STOP:
      return stopped(event);
    case SessionEventKind.RENEW:
      return {
        ...session,
        isOutdated: true
      };
    case SessionEventKind.REPLACE:
      return starting(event);
    default:
      return session;
  }
}

function stepStopped({ session, event }: { session: Stopped; event: SessionEvent }) {
  switch (event.kind) {
    case SessionEventKind.BRING_UP:
    case SessionEventKind.REPLACE:
      return starting(event);
    case SessionEventKind.RENEW:
      return {
        ...session,
        isOutdated: true
      };
    case SessionEventKind.KEY_ASKED:
      return {
        ...session,
        words: {
          status: LiveStatus.NEEDS_SETUP,
          detail: ""
        }
      };
    case SessionEventKind.SETUP_LEFT:
      // Nothing asks for setup any more, but why there is no conversation is still so
      return {
        ...session,
        words: {
          ...session.words,
          status: isAskingForSetup(session.words) ? "" : session.words.status
        }
      };
    default:
      return session;
  }
}

// The session after an event; the same object when the event means nothing to it
export function stepSession({ session, event }: { session: Session; event: SessionEvent }) {
  const isPutAway = event.kind === SessionEventKind.PUT_AWAY && session.kind !== SessionKind.AWAY;
  if (isPutAway) {
    const next: Session = {
      kind: SessionKind.AWAY,
      words: wordsOf(session)
    };
    return next;
  }

  switch (session.kind) {
    case SessionKind.AWAY:
      return event.kind === SessionEventKind.BRING_UP ? starting(event) : session;
    case SessionKind.STARTING:
      return stepStarting({
        session,
        event
      });
    case SessionKind.RUNNING:
      return stepRunning({
        session,
        event
      });
    case SessionKind.STOPPED:
      return stepStopped({
        session,
        event
      });
  }
}
