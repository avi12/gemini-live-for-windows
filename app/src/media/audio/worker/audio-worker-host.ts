import { errorMessage } from "@/lib/error-message.ts";
import { createMachine } from "@/lib/state/machine.ts";
import type { Change } from "@/lib/state/machine.ts";
import { AudioCommandKind, audioCommandSchema, AudioEventKind } from "@/media/audio/audio-protocol.ts";
import type { AudioCommand, AudioEvent } from "@/media/audio/audio-protocol.ts";
import { createAudioSession } from "@/media/audio/session/audio-session.ts";
import type { AudioSession, SessionGraph } from "@/media/audio/session/audio-session.ts";
import type { Clock } from "@/media/clock.ts";

import { HostEventKind, HostKind, isOver, sessionOf, step } from "./audio-host-state.ts";
import type { HostEvent, HostState } from "./audio-host-state.ts";

// The two ends of the worker's port, so the host runs against a MessageChannel in tests
export interface AudioPort {
  postMessage(event: AudioEvent, transfer?: readonly ArrayBuffer[]): void;
  on(event: "message", listener: (message: unknown) => void): void;
}

export interface OpenGraphRequest {
  microphoneId: string | null;
  speakerId: string | null;
  isLoopback: boolean;
}

type HostChange = Change<HostState<AudioSession>, HostEvent<AudioSession>>;

// Closes the session that is no longer held: the one before, or one that came too late. What Gemini still had
// to say goes on in the one that takes over: it belongs to the conversation, not to a speaker.
function settleSessions({ last, state, event }: HostChange) {
  const held = sessionOf(state);
  const before = sessionOf(last);
  const offered = event.kind === HostEventKind.OPENED ? event.session : null;
  const isTakenOver = before !== null && offered !== null && held === offered;
  if (isTakenOver) {
    offered.goOnWith(before.takeRest());
  }

  for (const session of [before, offered]) {
    const isLetGo = session !== held;
    if (isLetGo) {
      session?.dispose();
    }
  }
}

// What the main thread is told of a change, if anything
function eventOf({ last, state, event }: HostChange) {
  let said: AudioEvent | undefined;
  const isOpened = event.kind === HostEventKind.OPENED && state.kind === HostKind.PLAYING;
  if (isOpened) {
    said = { kind: AudioEventKind.STARTED };
  }

  const isBroken = event.kind === HostEventKind.BROKE && state !== last;
  if (isBroken) {
    said = {
      kind: AudioEventKind.BROKEN,
      message: event.message
    };
  }

  const isEnded = state.kind === HostKind.CLOSED && last.kind !== HostKind.CLOSED;
  if (isEnded) {
    said = { kind: AudioEventKind.DISPOSED };
  }

  return said;
}

function createSessionHolder({
  send,
  openGraph,
  clock
}: {
  send: (event: AudioEvent) => void;
  openGraph: (request: OpenGraphRequest) => Promise<SessionGraph>;
  clock: Clock;
}) {
  let isMuted = false;

  const machine = createMachine<HostState<AudioSession>, HostEvent<AudioSession>>({
    initial: {
      kind: HostKind.SILENT
    },
    step,
    stayOf: ({ kind }) => kind,
    // A session the new state does not hold is closed before anything is said
    follow(change) {
      settleSessions(change);
      const said = eventOf(change);
      if (said) {
        send(said);
      }
    }
  });

  // A graph that will not open, or opens but will not start, leaves the conversation the sound it had. One
  // that came after the worker was told to end is not started
  async function openSession(request: OpenGraphRequest) {
    let session: AudioSession | undefined;
    try {
      session = sessionOn(await openGraph(request));

      if (!isOver(machine.state)) {
        session.setMuted(isMuted);
        session.start();
      }

      return session;
    } catch (error) {
      session?.dispose();
      machine.send({ kind: HostEventKind.OPEN_FAILED });
      throw error;
    }
  }

  function sessionOn(graph: SessionGraph) {
    const session: AudioSession = createAudioSession({
      graph,
      clock,
      onMicChunk: pcm16 =>
        send({
          kind: AudioEventKind.MIC_CHUNK,
          pcm16
        }),
      onMicLevel: rms =>
        send({
          kind: AudioEventKind.MIC_LEVEL,
          rms
        }),
      onSpeakerLevel: rms =>
        send({
          kind: AudioEventKind.SPEAKER_LEVEL,
          rms
        }),
      onFailure: message =>
        machine.send({
          kind: HostEventKind.BROKE,
          session,
          message
        })
    });
    return session;
  }

  return {
    async start(request: OpenGraphRequest) {
      machine.send({ kind: HostEventKind.OPEN });

      if (isOver(machine.state)) {
        return;
      }

      const session = await openSession(request);
      machine.send({
        kind: HostEventKind.OPENED,
        session
      });
    },
    dispose: () => machine.send({ kind: HostEventKind.CLOSE }),
    play(pcm16: Uint8Array<ArrayBuffer>) {
      sessionOf(machine.state)?.play(pcm16);
    },
    flush() {
      sessionOf(machine.state)?.flush();
    },
    mute(isNowMuted: boolean) {
      isMuted = isNowMuted;
      sessionOf(machine.state)?.setMuted(isMuted);
    }
  };
}

async function handleCommand({
  holder,
  command
}: {
  holder: ReturnType<typeof createSessionHolder>;
  command: AudioCommand;
}) {
  switch (command.kind) {
    case AudioCommandKind.START:
      await holder.start({
        microphoneId: command.microphoneId,
        speakerId: command.speakerId,
        isLoopback: command.isLoopback
      });
      break;
    case AudioCommandKind.PLAY:
      holder.play(command.pcm16);
      break;
    case AudioCommandKind.FLUSH:
      holder.flush();
      break;
    case AudioCommandKind.MUTE:
      holder.mute(command.isMuted);
      break;
    default:
      holder.dispose();
  }
}

// The worker's whole behaviour: commands in, events out, one session at a time. Importing it does
// nothing; audio-worker.ts is the entry that calls it.
export function serveAudio({
  port,
  openGraph,
  clock
}: {
  port: AudioPort;
  openGraph: (request: OpenGraphRequest) => Promise<SessionGraph>;
  clock: Clock;
}) {
  function send(event: AudioEvent) {
    const transfer = "pcm16" in event ? [event.pcm16.buffer] : [];
    port.postMessage(event, transfer);
  }

  const holder = createSessionHolder({
    send,
    openGraph,
    clock
  });

  async function receive(message: unknown) {
    const parsed = audioCommandSchema.safeParse(message);
    if (!parsed.success) {
      send({
        kind: AudioEventKind.FAILED,
        message: `Unreadable audio command: ${parsed.error.message}`
      });
      return;
    }

    try {
      await handleCommand({
        holder,
        command: parsed.data
      });
    } catch (error) {
      send({
        kind: AudioEventKind.FAILED,
        message: errorMessage(error)
      });
    }
  }

  port.on("message", message => {
    void receive(message);
  });
}
