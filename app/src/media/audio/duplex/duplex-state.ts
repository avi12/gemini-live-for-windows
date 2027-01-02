// A conversation's audio as the main thread knows it, from the first opening to the end of its worker
// thread. `step` says what every event makes of it, and is the only place that does; audio-duplex.ts
// tells the worker, and whoever waits for an opening, what follows from the change.

// The devices to hear and speak through: Windows device ids, null for Windows' default
export interface AudioDevices {
  readonly microphoneId: string | null;
  readonly speakerId: string | null;
}

export const DuplexKind = {
  // Not started, or the first opening failed
  IDLE: "idle",
  // The worker was asked to open devices, and has not answered
  OPENING: "opening",
  RUNNING: "running",
  // It broke off: a headset was unplugged, say. Nothing is heard or said until devices are opened again
  BROKEN: "broken",
  // The worker's thread ended by itself: nothing opens any more
  GONE: "gone",
  // The worker was told to end, and is given a moment to let the devices go
  CLOSING: "closing",
  CLOSED: "closed"
} as const;

interface Running {
  kind: typeof DuplexKind.RUNNING;
  devices: AudioDevices;
}

// What an opening leaves as it is when it fails: what runs, runs on meanwhile
type Settled = { kind: typeof DuplexKind.IDLE | typeof DuplexKind.BROKEN } | Running;

interface Opening {
  kind: typeof DuplexKind.OPENING;
  devices: AudioDevices;
  before: Settled;
  // Whoever asked waits for this
  answer: PromiseWithResolvers<void>;
}

interface Gone {
  kind: typeof DuplexKind.GONE;
  // Why its thread ended, for whoever asks for the sound after that
  reason: string;
}

export type DuplexState = Settled | Opening | Gone | { kind: typeof DuplexKind.CLOSING | typeof DuplexKind.CLOSED };

export const DuplexEventKind = {
  OPEN: "open",
  OPENED: "opened",
  // What the worker was asked for could not be done: the devices would not open
  FAILED: "failed",
  // What was heard broke off. Not `failed`: others may be opening by then, and it is not them
  BROKE: "broke",
  THREAD_ENDED: "threadEnded",
  CLOSE: "close",
  // The worker let the devices go, or its moment is over
  CLOSED: "closed"
} as const;

interface OpenEvent {
  kind: typeof DuplexEventKind.OPEN;
  devices: AudioDevices;
  answer: PromiseWithResolvers<void>;
}

export type DuplexEvent =
  | OpenEvent
  | {
      kind: typeof DuplexEventKind.FAILED | typeof DuplexEventKind.BROKE | typeof DuplexEventKind.THREAD_ENDED;
      message: string;
    }
  | { kind: typeof DuplexEventKind.OPENED | typeof DuplexEventKind.CLOSE | typeof DuplexEventKind.CLOSED };

export const NOT_OPEN: DuplexState = { kind: DuplexKind.IDLE };

const BROKEN_OFF: Settled = { kind: DuplexKind.BROKEN };

// Nothing is played or opened from here on
export function isOver({ kind }: DuplexState) {
  return kind === DuplexKind.GONE || kind === DuplexKind.CLOSING || kind === DuplexKind.CLOSED;
}

/** The devices the conversation is on: while others are opening, still the ones before. Null without sound. */
export function devicesHeard(state: DuplexState) {
  const settled = state.kind === DuplexKind.OPENING ? state.before : state;
  return settled.kind === DuplexKind.RUNNING ? settled.devices : null;
}

/** Whether a conversation that has started is without these devices: on others, or on none any more. */
export function isWithout({ state, devices }: { state: DuplexState; devices: AudioDevices }) {
  switch (state.kind) {
    case DuplexKind.RUNNING:
      return state.devices.microphoneId !== devices.microphoneId || state.devices.speakerId !== devices.speakerId;
    case DuplexKind.BROKEN:
    case DuplexKind.GONE:
      return true;
    default:
      return false;
  }
}

function runningOn(devices: AudioDevices) {
  const running: Running = {
    kind: DuplexKind.RUNNING,
    devices
  };
  return running;
}

// One opening at a time, since the worker's answer does not say which one it is for
function open({ state, event }: { state: DuplexState; event: OpenEvent }) {
  switch (state.kind) {
    case DuplexKind.IDLE:
    case DuplexKind.RUNNING:
    case DuplexKind.BROKEN: {
      const opening: Opening = {
        kind: DuplexKind.OPENING,
        devices: event.devices,
        before: state,
        answer: event.answer
      };
      return opening;
    }
    default:
      return state;
  }
}

function breakOff(state: DuplexState) {
  if (state.kind === DuplexKind.RUNNING) {
    return BROKEN_OFF;
  }

  const isBrokenMeanwhile = state.kind === DuplexKind.OPENING && state.before.kind === DuplexKind.RUNNING;
  if (!isBrokenMeanwhile) {
    return state;
  }

  const opening: Opening = {
    ...state,
    before: BROKEN_OFF
  };
  return opening;
}

function endThread({ state, reason }: { state: DuplexState; reason: string }) {
  switch (state.kind) {
    case DuplexKind.CLOSING:
    case DuplexKind.CLOSED:
      return { kind: DuplexKind.CLOSED };
    // An error is followed by the end it brings, which says nothing of its cause
    case DuplexKind.GONE:
      return state;
    default: {
      const gone: Gone = {
        kind: DuplexKind.GONE,
        reason
      };
      return gone;
    }
  }
}

export function step({ state, event }: { state: DuplexState; event: DuplexEvent }) {
  switch (event.kind) {
    case DuplexEventKind.OPEN:
      return open({
        state,
        event
      });
    case DuplexEventKind.OPENED:
      return state.kind === DuplexKind.OPENING ? runningOn(state.devices) : state;
    case DuplexEventKind.FAILED:
      return state.kind === DuplexKind.OPENING ? state.before : state;
    case DuplexEventKind.BROKE:
      return breakOff(state);
    case DuplexEventKind.THREAD_ENDED:
      return endThread({
        state,
        reason: event.message
      });
    case DuplexEventKind.CLOSE:
      return isOver(state) ? state : { kind: DuplexKind.CLOSING };
    case DuplexEventKind.CLOSED:
      return isOver(state) ? { kind: DuplexKind.CLOSED } : state;
  }
}
