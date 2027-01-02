// What the audio worker holds open. `step` says what every event makes of it, and is the only place that
// does; audio-worker-host.ts closes whatever session the new state no longer holds.

export const HostKind = {
  // No graph: nothing was asked for yet, or the first one would not open
  SILENT: "silent",
  OPENING: "opening",
  PLAYING: "playing",
  // The graph broke off, and is closed. Its session only keeps what Gemini still has to say, for the next one
  BROKEN: "broken",
  // Told to end while a graph was opening: Windows cannot be stopped there, so the end waits for it, to
  // close it
  CLOSING: "closing",
  CLOSED: "closed"
} as const;

// What an opening leaves as it is when it fails
type Settled<Session> =
  | { kind: typeof HostKind.SILENT }
  | {
      kind: typeof HostKind.PLAYING | typeof HostKind.BROKEN;
      session: Session;
    };

interface Opening<Session> {
  kind: typeof HostKind.OPENING;
  // Goes on until the new graph is open: one that will not open leaves the conversation its sound
  before: Settled<Session>;
}

export type HostState<Session> =
  | Settled<Session>
  | Opening<Session>
  | { kind: typeof HostKind.CLOSING }
  | { kind: typeof HostKind.CLOSED };

export const HostEventKind = {
  OPEN: "open",
  OPENED: "opened",
  OPEN_FAILED: "openFailed",
  // The graph that was heard is no more: a device was unplugged, say
  BROKE: "broke",
  CLOSE: "close"
} as const;

export type HostEvent<Session> =
  | { kind: typeof HostEventKind.OPEN | typeof HostEventKind.OPEN_FAILED | typeof HostEventKind.CLOSE }
  | {
      kind: typeof HostEventKind.OPENED;
      session: Session;
    }
  | {
      kind: typeof HostEventKind.BROKE;
      session: Session;
      message: string;
    };

// Nothing is opened from here on
export function isOver<Session>({ kind }: HostState<Session>) {
  return kind === HostKind.CLOSING || kind === HostKind.CLOSED;
}

// The session that is heard, or that was until it broke off, if any
export function sessionOf<Session>(state: HostState<Session>) {
  const settled = state.kind === HostKind.OPENING ? state.before : state;
  return "session" in settled ? settled.session : null;
}

function opening<Session>(before: Settled<Session>) {
  const state: Opening<Session> = {
    kind: HostKind.OPENING,
    before
  };
  return state;
}

// A graph that took another's place, or none has any more, can break off unheard
function breakOff<Session>({ state, session }: { state: HostState<Session>; session: Session }) {
  if (sessionOf(state) !== session) {
    return state;
  }

  const broken: Settled<Session> = {
    kind: HostKind.BROKEN,
    session
  };
  return state.kind === HostKind.OPENING ? opening(broken) : broken;
}

export function step<Session>({ state, event }: { state: HostState<Session>; event: HostEvent<Session> }) {
  const isEnding = state.kind === HostKind.CLOSING || state.kind === HostKind.CLOSED;
  if (isEnding) {
    const isOpenAnswered = event.kind === HostEventKind.OPENED || event.kind === HostEventKind.OPEN_FAILED;
    return isOpenAnswered ? { kind: HostKind.CLOSED } : state;
  }

  switch (event.kind) {
    case HostEventKind.OPEN:
      return state.kind === HostKind.OPENING ? state : opening(state);
    case HostEventKind.OPENED:
      return {
        kind: HostKind.PLAYING,
        session: event.session
      };
    case HostEventKind.OPEN_FAILED:
      return state.kind === HostKind.OPENING ? state.before : state;
    case HostEventKind.BROKE:
      return breakOff({
        state,
        session: event.session
      });
    case HostEventKind.CLOSE:
      return { kind: state.kind === HostKind.OPENING ? HostKind.CLOSING : HostKind.CLOSED };
  }
}
