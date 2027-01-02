import { createEmitter } from "@/lib/emitter.ts";
import { noop } from "@/lib/noop.ts";
import { createMachine } from "@/lib/state/machine.ts";
import type { Change } from "@/lib/state/machine.ts";
import type { AudioDuplex } from "@/live/ports.ts";

import { AudioCommandKind, AudioEventKind, audioEventSchema } from "./audio-protocol.ts";
import type { AudioCommand, AudioEvent } from "./audio-protocol.ts";
import { devicesHeard, DuplexEventKind, DuplexKind, isOver, isWithout, NOT_OPEN, step } from "./duplex/duplex-state.ts";
import type { AudioDevices, DuplexEvent, DuplexState } from "./duplex/duplex-state.ts";

export type { AudioDevices };

const DISPOSE_GRACE_MILLISECONDS = 1000;
// Windows cannot be stopped while it opens a microphone, and a thread ended in the middle of it could not
// close the one it is given. So it gets the time to, which a Bluetooth headset needs seconds of
const OPENING_GRACE_MILLISECONDS = 15_000;

// The main thread's end of the audio worker: post a command (optionally handing buffers over), hear
// what comes back, terminate. The Worker-backed one is audio-worker-link.ts; tests pass a fake.
export interface AudioWorkerLink {
  post(command: AudioCommand, transfer?: readonly ArrayBuffer[]): void;
  onMessage(listener: (message: unknown) => void): void;
  terminate(): Promise<void>;
}

function createHubs() {
  return {
    chunks: createEmitter<Uint8Array>(),
    micLevels: createEmitter<number>(),
    speakerLevels: createEmitter<number>(),
    failures: createEmitter<string>()
  };
}

function createMute(link: AudioWorkerLink) {
  let isMuted = false;
  return {
    get isMuted() {
      return isMuted;
    },
    set isMuted(isNowMuted: boolean) {
      isMuted = isNowMuted;
      link.post({
        kind: AudioCommandKind.MUTE,
        isMuted: isNowMuted
      });
    },
    // What the worker sent before it heard of the mute is still on its way: it is passed on as silence
    applyTo: (pcm16: Uint8Array) => (isMuted ? new Uint8Array(pcm16.length) : pcm16)
  };
}

type DuplexChange = Change<DuplexState, DuplexEvent>;

function refusalIn(state: DuplexState) {
  const refusal = `The audio cannot open while it is ${state.kind}`;
  return state.kind === DuplexKind.GONE ? `${refusal}: ${state.reason}` : refusal;
}

// Whoever asks for an opening hears how it ended, whatever ended it, or that there was none
function answerOpening({ last, state, event }: DuplexChange) {
  const isRefused =
    event.kind === DuplexEventKind.OPEN && !(state.kind === DuplexKind.OPENING && state.answer === event.answer);
  if (isRefused) {
    event.answer.reject(new Error(refusalIn(state)));
    return;
  }

  const isAnswered = last.kind === DuplexKind.OPENING && state.kind !== DuplexKind.OPENING;
  if (!isAnswered) {
    return;
  }

  switch (event.kind) {
    case DuplexEventKind.OPENED:
      last.answer.resolve();
      break;
    case DuplexEventKind.FAILED:
    case DuplexEventKind.THREAD_ENDED:
      last.answer.reject(new Error(event.message));
      break;
    default:
      last.answer.reject(new Error("The audio was closed while it was opening"));
  }
}

// What went wrong that nobody waits for an answer about; undefined when nothing did. That the sound broke
// off is said at once, whatever is opening by then.
function failureOf({ last, state, event }: DuplexChange) {
  if (!("message" in event)) {
    return undefined;
  }

  const isSoundLost = devicesHeard(last) !== null && devicesHeard(state) === null;
  const isUnasked = event.kind === DuplexEventKind.FAILED && last.kind !== DuplexKind.OPENING && !isOver(last);
  const isFailure = isSoundLost || isUnasked;
  return isFailure ? event.message : undefined;
}

// The state of the audio, and what the worker is told as it changes
function createLifecycle({
  link,
  failures,
  isLoopback
}: {
  link: AudioWorkerLink;
  failures: ReturnType<typeof createEmitter<string>>;
  isLoopback: boolean;
}) {
  function enter({ last, state }: DuplexChange) {
    switch (state.kind) {
      case DuplexKind.OPENING:
        link.post({
          kind: AudioCommandKind.START,
          ...state.devices,
          isLoopback
        });
        break;
      case DuplexKind.CLOSING: {
        link.post({ kind: AudioCommandKind.DISPOSE });
        // A worker that never acknowledges is ended anyway
        const isMidOpening = last.kind === DuplexKind.OPENING;
        const grace = isMidOpening ? OPENING_GRACE_MILLISECONDS : DISPOSE_GRACE_MILLISECONDS;
        setTimeout(() => machine.send({ kind: DuplexEventKind.CLOSED }), grace).unref();
        break;
      }
      case DuplexKind.CLOSED:
        void link.terminate();
        break;
      default:
    }
  }

  const machine = createMachine<DuplexState, DuplexEvent>({
    initial: NOT_OPEN,
    step,
    stayOf: ({ kind }) => kind,
    follow(change) {
      if (change.state.kind !== change.last.kind) {
        enter(change);
      }

      answerOpening(change);
      const failure = failureOf(change);
      if (failure !== undefined) {
        failures.emit(failure);
      }
    }
  });

  return machine;
}

type Lifecycle = ReturnType<typeof createLifecycle>;

// Opens the graph on the devices chosen now, and again when another is chosen while it runs
function createOpener({ lifecycle, devices }: { lifecycle: Lifecycle; devices: () => AudioDevices }) {
  async function open({ microphoneId, speakerId }: AudioDevices) {
    const answer = Promise.withResolvers<void>();
    lifecycle.send({
      kind: DuplexEventKind.OPEN,
      devices: {
        microphoneId,
        speakerId
      },
      answer
    });
    await answer.promise;
  }

  async function followDevices() {
    // What is opening comes first, however it ends; another choice may have gone ahead meanwhile
    while (lifecycle.state.kind === DuplexKind.OPENING) {
      await lifecycle.state.answer.promise.catch(noop);
    }

    const chosen = devices();
    const isToOpen = isWithout({
      state: lifecycle.state,
      devices: chosen
    });
    if (isToOpen) {
      await open(chosen);
    }
  }

  return {
    start: () => open(devices()),
    followDevices
  };
}

function listenToWorker({
  link,
  hubs,
  mute,
  lifecycle
}: {
  link: AudioWorkerLink;
  hubs: ReturnType<typeof createHubs>;
  mute: ReturnType<typeof createMute>;
  lifecycle: Lifecycle;
}) {
  function route(event: AudioEvent) {
    switch (event.kind) {
      case AudioEventKind.MIC_CHUNK:
        hubs.chunks.emit(mute.applyTo(event.pcm16));
        break;
      case AudioEventKind.MIC_LEVEL:
        hubs.micLevels.emit(event.rms);
        break;
      case AudioEventKind.SPEAKER_LEVEL:
        hubs.speakerLevels.emit(event.rms);
        break;
      case AudioEventKind.FAILED:
        lifecycle.send({
          kind: DuplexEventKind.FAILED,
          message: event.message
        });
        break;
      case AudioEventKind.BROKEN:
        lifecycle.send({
          kind: DuplexEventKind.BROKE,
          message: event.message
        });
        break;
      case AudioEventKind.THREAD_ENDED:
        lifecycle.send({
          kind: DuplexEventKind.THREAD_ENDED,
          message: event.message
        });
        break;
      case AudioEventKind.STARTED:
        lifecycle.send({ kind: DuplexEventKind.OPENED });
        break;
      case AudioEventKind.DISPOSED:
        lifecycle.send({ kind: DuplexEventKind.CLOSED });
        break;
    }
  }

  link.onMessage(message => {
    const parsed = audioEventSchema.safeParse(message);
    if (!parsed.success) {
      lifecycle.send({
        kind: DuplexEventKind.FAILED,
        message: `Unreadable audio event: ${parsed.error.message}`
      });
      return;
    }

    route(parsed.data);
  });
}

function postPlay({ link, pcm16 }: { link: AudioWorkerLink; pcm16: Uint8Array }) {
  const copy = pcm16.slice();
  link.post(
    {
      kind: AudioCommandKind.PLAY,
      pcm16: copy
    },
    [copy.buffer]
  );
}

// AudioDuplex over a worker. `devices` is read when starting, and by `followDevices` when the pill's
// pickers changed one in the middle of a conversation. `isLoopback` swaps the
// real devices for the device-free fixture graph, for tests.
export function createAudioDuplex({
  link,
  devices,
  isLoopback = false
}: {
  link: AudioWorkerLink;
  devices: () => AudioDevices;
  isLoopback?: boolean;
}) {
  const hubs = createHubs();
  const lifecycle = createLifecycle({
    link,
    failures: hubs.failures,
    isLoopback
  });
  const opener = createOpener({
    lifecycle,
    devices
  });
  const mute = createMute(link);

  listenToWorker({
    link,
    hubs,
    mute,
    lifecycle
  });

  return {
    get isMuted() {
      return mute.isMuted;
    },
    set isMuted(isMuted: boolean) {
      mute.isMuted = isMuted;
    },
    start: opener.start,
    followDevices: opener.followDevices,
    onMicChunk: hubs.chunks.subscribe,
    onMicLevel: hubs.micLevels.subscribe,
    onSpeakerLevel: hubs.speakerLevels.subscribe,
    onFailure: hubs.failures.subscribe,
    play(pcm16: Uint8Array) {
      if (isOver(lifecycle.state)) {
        return;
      }

      postPlay({
        link,
        pcm16
      });
    },
    flush: () => link.post({ kind: AudioCommandKind.FLUSH }),
    dispose: () => lifecycle.send({ kind: DuplexEventKind.CLOSE })
  } satisfies AudioDuplex;
}
