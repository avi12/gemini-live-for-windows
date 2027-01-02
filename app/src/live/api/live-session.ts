import { LiveStatus } from "@/contracts/live-engine.ts";
import { noop } from "@/lib/noop.ts";
import { createMachine } from "@/lib/state/machine.ts";
import {
  attemptOf,
  type Connection,
  type ConnectionEvent,
  ConnectionEventKind,
  ConnectionKind,
  isAnswering,
  isResuming,
  listeningSocket,
  openFailure,
  socketOf,
  speechToHandOver,
  step
} from "@/live/api/connection/connection-state.ts";
import {
  AUDIO_MIME_TYPE,
  CloseCode,
  FRAME_MIME_TYPE,
  INVALID_MESSAGE_REASON,
  LIVE_ENDPOINT,
  NORMAL_CLOSE_REASON,
  SESSION_CLOSE_TIMEOUT_MS
} from "@/live/api/constants.ts";
import { parseServerFrame, type RealtimeInput, serializeClientMessage } from "@/live/api/protocol.ts";
import { SessionEventKind, toSessionEvents, unhandledFields } from "@/live/api/server-events.ts";
import { buildSetup } from "@/live/api/session-setup.ts";
import type { LiveSocket, SocketClose, SocketConnector } from "@/live/api/socket.ts";
import type { LiveConfig, LogSink } from "@/live/ports.ts";

interface SessionListeners {
  onAudio(pcm16: Uint8Array): void;
  onInterrupted(): void;
  onUserText(text: string): void;
  onModelText(text: string): void;
  // Heard to its end, interrupted or cut off: what either side says next is about something else
  onAnswerOver(): void;
  onStatus(status: string): void;
  onClosed(reason: string): void;
}

interface LiveSessionDeps {
  readonly config: LiveConfig;
  readonly connect: SocketConnector;
  readonly listeners: SessionListeners;
  readonly log: LogSink;
}

function encodeBase64(bytes: Uint8Array) {
  // A view, not a copy: this runs for every mic chunk and screen frame
  return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString("base64");
}

// Each field this app does nothing with is named once
function createUnhandledLog(log: LogSink) {
  const seen = new Set<string>();

  return function logUnhandled(data: Parameters<typeof unhandledFields>[0]) {
    for (const field of unhandledFields(data)) {
      if (seen.has(field)) {
        continue;
      }

      seen.add(field);
      log(`live api: ignoring "${field}"`);
    }
  };
}

// What a connection says once it is over is for nobody
function createHearing(signal: AbortSignal) {
  return function whileUnderway<Args extends unknown[]>(listener: (...args: Args) => void) {
    return (...args: Args) => {
      if (!signal.aborted) {
        listener(...args);
      }
    };
  };
}

// The server has a moment to say goodbye, and no more
async function waitUntilClosed(socket: LiveSocket) {
  const closed = Promise.withResolvers<void>();
  const timer = setTimeout(closed.resolve, SESSION_CLOSE_TIMEOUT_MS);
  socket.onClose(() => closed.resolve());
  await closed.promise;
  clearTimeout(timer);
}

// One Gemini Live conversation over the BidiGenerateContent WebSocket. Mic audio and screen frames
// flow up as independent realtimeInput messages while model audio flows down; nothing is
// turn-based on the wire. Voice activity detection and barge-in run on Google's side.
export function createLiveSession({ config, connect, listeners, log }: LiveSessionDeps) {
  const logUnhandled = createUnhandledLog(log);
  const opened = Promise.withResolvers<void>();
  // A session let go before it was opened has nobody waiting
  opened.promise.catch(noop);
  // What the next socket goes on with the same conversation by
  let resumeHandle: string | undefined;

  const machine = createMachine<Connection, ConnectionEvent>({
    initial: {
      kind: ConnectionKind.NEW
    },
    step,
    stayOf: attemptOf,
    follow({ last, state, signal }) {
      if (state.kind === last.kind) {
        return;
      }

      if (state.kind === ConnectionKind.CONNECTING) {
        dial(signal);
      }

      // Ahead of everything that is said from now on
      const unheard = speechToHandOver({
        last,
        state
      });
      for (const pcm16 of unheard) {
        sendAudio(pcm16);
      }

      report({
        last,
        state
      });
    }
  });

  // Until the server first accepts it is `open` that says how it went, and from then on the listeners
  function report({ last, state }: { last: Connection; state: Connection }) {
    const failure = openFailure(state);
    if (failure !== null) {
      opened.reject(new Error(failure));
    }

    const isAnswerOver = isAnswering(last) && !isAnswering(state);
    if (isAnswerOver) {
      listeners.onAnswerOver();
    }

    const isAccepted = last.kind === ConnectionKind.CONNECTING && state.kind === ConnectionKind.LIVE;
    if (isAccepted) {
      opened.resolve();
    }

    const isFirst = last.kind === ConnectionKind.CONNECTING && !isResuming(last);
    if (isFirst) {
      return;
    }

    if (isAccepted) {
      listeners.onStatus(LiveStatus.LISTENING);
    }

    const isReconnecting = state.kind === ConnectionKind.CONNECTING && isResuming(state);
    if (isReconnecting) {
      listeners.onStatus(LiveStatus.RECONNECTING);
    }

    if (state.kind === ConnectionKind.ENDED) {
      listeners.onClosed(state.reason);
    }
  }

  // The signal is the connection's: the socket is let go the moment the session moves on from it
  function dial(signal: AbortSignal) {
    let socket: LiveSocket;
    try {
      socket = connect(`${LIVE_ENDPOINT}?${new URLSearchParams({ key: config.apiKey() })}`);
    } catch {
      machine.send({ kind: ConnectionEventKind.FAILED });
      return;
    }

    signal.addEventListener("abort", () =>
      socket.close({
        code: CloseCode.NORMAL_CLOSURE,
        reason: NORMAL_CLOSE_REASON
      })
    );
    machine.send({
      kind: ConnectionEventKind.DIALED,
      socket
    });
    listen({
      socket,
      signal
    });
  }

  function listen({ socket, signal }: { socket: LiveSocket; signal: AbortSignal }) {
    const whileUnderway = createHearing(signal);
    const hear = whileUnderway(onServerEvent);
    socket.onOpen(
      whileUnderway(() =>
        socket.send(
          serializeClientMessage({
            setup: buildSetup({
              config,
              resumeHandle
            })
          })
        )
      )
    );
    socket.onError(whileUnderway(() => machine.send({ kind: ConnectionEventKind.FAILED })));
    socket.onClose(
      whileUnderway(({ reason }: SocketClose) =>
        machine.send({
          kind: ConnectionEventKind.CLOSED,
          reason
        })
      )
    );
    socket.onMessage(
      whileUnderway((text: string) => {
        for (const event of read(text)) {
          hear(event);
        }
      })
    );
  }

  // What a message says. One that answers the setup, or that this app cannot read, is for the
  // connection alone.
  function read(text: string) {
    const parsed = parseServerFrame(text);
    if (machine.state.kind === ConnectionKind.CONNECTING) {
      // The server accepts the setup before it says anything else
      const isAccepted = parsed.success && parsed.data.setupComplete !== undefined;
      machine.send(
        isAccepted
          ? { kind: ConnectionEventKind.SETUP_ACCEPTED }
          : {
              kind: ConnectionEventKind.CLOSED,
              reason: text
            }
      );
      return [];
    }

    if (!parsed.success) {
      machine.send({
        kind: ConnectionEventKind.CLOSED,
        reason: INVALID_MESSAGE_REASON
      });
      return [];
    }

    logUnhandled(parsed.data);
    return toSessionEvents(parsed.data);
  }

  function onServerEvent(event: ReturnType<typeof toSessionEvents>[number]) {
    switch (event.kind) {
      case SessionEventKind.ANSWERING:
        machine.send({ kind: ConnectionEventKind.ANSWERING });
        break;
      case SessionEventKind.AUDIO:
        listeners.onAudio(event.pcm16);
        break;
      case SessionEventKind.INTERRUPTED:
        listeners.onInterrupted();
        break;
      case SessionEventKind.USER_TEXT:
        listeners.onUserText(event.text);
        break;
      case SessionEventKind.MODEL_TEXT:
        listeners.onModelText(event.text);
        break;
      case SessionEventKind.ANSWER_OVER:
        machine.send({ kind: ConnectionEventKind.ANSWER_OVER });
        break;
      case SessionEventKind.RESUME_HANDLE:
        resumeHandle = event.handle;
        break;
      case SessionEventKind.GO_AWAY:
        log(`goAway in ${event.timeLeft ?? "?"} - resuming once no answer is under way`);
        machine.send({ kind: ConnectionEventKind.GO_AWAY });
        break;
    }
  }

  // Not sent, and false, unless Gemini listens: a socket still being set up takes nothing but its setup
  function sendRealtime(realtimeInput: RealtimeInput) {
    const socket = listeningSocket(machine.state);
    socket?.send(serializeClientMessage({ realtimeInput }));
    return socket !== null;
  }

  // A picture is taken again, but what the person says is said once: the connection keeps what nobody took
  function sendAudio(pcm16: Uint8Array) {
    const isHeard = sendRealtime({
      audio: {
        mimeType: AUDIO_MIME_TYPE,
        data: encodeBase64(pcm16)
      }
    });
    if (!isHeard) {
      machine.send({
        kind: ConnectionEventKind.UNHEARD,
        pcm16
      });
    }
  }

  return {
    open() {
      machine.send({ kind: ConnectionEventKind.OPEN });
      return opened.promise;
    },
    async dispose() {
      const socket = socketOf(machine.state);
      const closed = socket?.isOpen() ? waitUntilClosed(socket) : undefined;
      machine.send({ kind: ConnectionEventKind.DISPOSE });
      await closed;
    },
    sendAudio,
    sendFrame: (jpeg: Uint8Array) =>
      sendRealtime({
        video: {
          mimeType: FRAME_MIME_TYPE,
          data: encodeBase64(jpeg)
        }
      })
  };
}
