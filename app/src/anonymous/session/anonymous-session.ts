import { pauseForRobotCheck } from "@/anonymous/robot-check-pause.ts";
import {
  closedError,
  createLiveConnection,
  failureOfError,
  type LiveConnection
} from "@/anonymous/session/connection/live-connection.ts";
import { type UplinkInput, withQuestion } from "@/anonymous/session/connection/uplink-queue.ts";
import { type AnonymousError, AnonymousFailure, SETUP_TIMEOUT_MS } from "@/anonymous/session/constants.ts";
import { type DownlinkEvent, DownlinkKind } from "@/anonymous/session/downlink-events.ts";
import type { HttpFetch } from "@/anonymous/session/http.ts";
import {
  type ConnectingState,
  connectionOf,
  hasLeftover,
  isConnecting,
  isReplying,
  isSecondTry,
  isUnderway,
  type SessionEvent,
  SessionEventKind,
  SessionKind,
  type SessionState,
  step
} from "@/anonymous/session/lifecycle/session-state.ts";
import { createMp3Decoder, type Mp3DecoderFactory } from "@/anonymous/session/mp3-decoder.ts";
import { createPlaybackReports } from "@/anonymous/session/playback-reports.ts";
import { createUnansweredQuestion } from "@/anonymous/session/question/unanswered-question.ts";
import { createReplyPlayer, type ReplyPlayer } from "@/anonymous/session/reply-player.ts";
import { sharedTokens, type TokenProvider } from "@/anonymous/session/tokens.ts";
import type { VoiceSample } from "@/anonymous/speech/reply-voice.ts";
import { createSpeechSource, type SpeechSource } from "@/anonymous/speech/speech-client.ts";
import { type Change, createMachine } from "@/lib/state/machine.ts";
import type { LogSink } from "@/live/ports.ts";

type State = SessionState<LiveConnection>;
type Event = SessionEvent<LiveConnection>;

export interface AnonymousListeners {
  onAudio: (pcm16: Uint8Array) => void;
  // What is queued on the speaker must go: a barge-in, or a voice's sample about to be heard
  onFlush: () => void;
  // The user's whole utterance so far: the server sends transcripts cumulatively, and a later one may revise
  // it, up to the final one. That one may come once Gemini has begun to answer
  onUserText: (utterance: { text: string; isFinal: boolean }) => void;
  // One fragment of Gemini's answer, and whether a reply begins with it
  onModelText: (fragment: { text: string; isFirst: boolean }) => void;
  // The next connection takes the place of one that was open. What the last one was told and shown is not
  // known on it, other than what never went up, which it is given. A question still waiting for its answer
  // is asked again: what Gemini says next takes the place of what it had said of it
  onTakenOver: (how: { isAskedAgain: boolean }) => void;
  // `reason` is an AnonymousFailure
  onClosed: (reason: string) => void;
}

export interface AnonymousSessionDeps {
  readonly listeners: AnonymousListeners;
  readonly log: LogSink;
  readonly fetch?: HttpFetch;
  readonly tokens?: TokenProvider;
  // Says whose conversation it is. An account's is kept by Google, so each new connection goes on with it
  readonly accountHeaders?: () => readonly string[];
  readonly now?: () => number;
  readonly timeZone?: () => string;
  readonly createDecoder?: Mp3DecoderFactory;
  readonly setupTimeoutMs?: number;
  // The chosen voice's id, read for every sentence; null is the voice Live itself speaks in
  readonly voice?: () => string | null;
  readonly speak?: SpeechSource;
}

function withDefaults(deps: AnonymousSessionDeps) {
  return {
    fetch: (url: string, init?: RequestInit) => fetch(url, init),
    tokens: sharedTokens,
    now: Date.now,
    timeZone: () => Intl.DateTimeFormat().resolvedOptions().timeZone,
    createDecoder: createMp3Decoder,
    setupTimeoutMs: SETUP_TIMEOUT_MS,
    voice: () => null,
    speak: createSpeechSource(),
    ...deps
  };
}

/**
 * One Gemini Live conversation over Google's own WebChannel, with no account. Same shape as the
 * API-key session: sendAudio and sendFrame go up, the listeners hear what comes down. Replies
 * arrive as MP3 and are decoded to PCM16 before onAudio. When the server drops a connection that had
 * answered, the next one takes over unheard: the reply plays on and the mic is kept, but Gemini
 * does not remember what was said before. A question it had not finished answering is asked again.
 */
export function createAnonymousSession(given: AnonymousSessionDeps) {
  const deps = withDefaults(given);
  const { listeners, log } = deps;
  // Pending for as long as a connection is being set up
  let settled = Promise.withResolvers<void>();
  let player: ReplyPlayer | undefined;
  // Outlives the connection it came with: the reply left over from that one is still said with it
  let speechKey: string | undefined;
  let conversationId: string | undefined;
  const question = createUnansweredQuestion();
  const machine = createMachine<State, Event>({
    initial: {
      kind: SessionKind.NEW
    },
    step,
    stayOf: connectionOf,
    follow
  });
  const playback = createPlaybackReports({
    now: deps.now,
    send: report => connectionOf(machine.state)?.sendReport(report)
  });

  function follow({ last, state, event }: Change<State, Event>) {
    heedRobotCheck(event);
    const left = connectionOf(last);
    const isMoved = connectionOf(state) !== left;
    const unsent = isMoved ? leave(left) : [];

    // The server does not know that a reply it dropped is still playing, so it cannot say it was cut
    const isLeftoverCut = state.kind === SessionKind.OPEN && hasLeftover(last) && !hasLeftover(state);
    if (isLeftoverCut) {
      interrupt();
    }

    if (!isConnecting(state)) {
      settled.resolve();
      tellEnd({
        last,
        state
      });
      return;
    }

    if (!isConnecting(last)) {
      settled = Promise.withResolvers();
    }

    const isTakenOver = last.kind === SessionKind.OPEN;
    const repeated = isTakenOver ? questionAfter(event) : undefined;
    if (repeated) {
      log("anonymous: asking the unanswered question again");
      player?.onDropped();
      listeners.onFlush();
    } else if (isTakenOver) {
      player?.onComplete();
    }

    if (isMoved) {
      connect({
        connecting: state,
        unsent: repeated
          ? withQuestion({
              unsent,
              question: repeated
            })
          : unsent
      });
    }

    if (isTakenOver) {
      listeners.onTakenOver({ isAskedAgain: repeated !== undefined });
    }
  }

  // The sound of what the lost connection left unanswered. An account's conversation is kept by Google, so
  // the next connection knows what was asked there
  function questionAfter(event: Event) {
    const isForgotten = event.kind === SessionEventKind.LOST && !deps.accountHeaders;
    return isForgotten ? question.askAgain() : undefined;
  }

  // Whatever the conversation has come to, also once it was put away: each further request may prolong
  // the check, so it holds back the conversations after this one
  function heedRobotCheck(event: Event) {
    const isChecked = event.kind === SessionEventKind.LOST && event.failure.failure === AnonymousFailure.ROBOT_CHECK;
    if (isChecked) {
      pauseForRobotCheck();
    }
  }

  // Gives back what the connection did not send of what was said and shown
  function leave(connection: LiveConnection | undefined) {
    player?.onConnectionLeft();
    return connection?.stop() ?? [];
  }

  // A conversation that never opened tells whoever opens it instead
  function tellEnd({ last, state }: Pick<Change<State, Event>, "last" | "state">) {
    if (!isUnderway(last)) {
      return;
    }

    const failure = state.kind === SessionKind.ENDED ? state.failure : undefined;
    if (failure) {
      log(`anonymous session ended: ${failure.message}`);
      listeners.onClosed(failure.failure);
    }
  }

  function connect({
    connecting,
    unsent
  }: {
    connecting: ConnectingState<LiveConnection>;
    unsent: readonly UplinkInput[];
  }) {
    const { connection, cause } = connecting;
    // Ahead of whatever is said from now on
    connection.takeOver(unsent);

    if (isSecondTry(connecting)) {
      log(`anonymous setup failed (${cause?.message}); reading the page again`);
      deps.tokens.clear();
    } else if (cause) {
      log(`anonymous connection lost (${cause.message}); reconnecting`);
    }

    void open(connection);
  }

  async function open(connection: LiveConnection) {
    try {
      ({ speechKey } = await connection.open());
    } catch (error) {
      lose({
        connection,
        failure: failureOfError(error)
      });
    }
  }

  // Costs nothing until it is opened
  function newConnection() {
    const connection: LiveConnection = createLiveConnection({
      ...deps,
      conversationId: deps.accountHeaders ? conversationId : undefined,
      onEvent(event) {
        const isFirst = !isReplying(machine.state);
        machine.send({
          kind: SessionEventKind.HEARD,
          connection,
          said: event.kind
        });
        handle({
          event,
          isFirst
        });
      },
      onLost: failure =>
        lose({
          connection,
          failure
        })
    });
    return connection;
  }

  function lose({ connection, failure }: { connection: LiveConnection; failure: AnonymousError }) {
    machine.send({
      kind: SessionEventKind.LOST,
      connection,
      failure,
      next: newConnection()
    });
  }

  function interrupt() {
    player?.onInterrupted();
    listeners.onFlush();
  }

  function handle({ event, isFirst }: { event: DownlinkEvent; isFirst: boolean }) {
    const isNews = question.onHeard(event);
    if (!isNews) {
      return;
    }

    switch (event.kind) {
      case DownlinkKind.USER_TEXT:
        listeners.onUserText(event);
        break;
      case DownlinkKind.MODEL_TEXT:
        listeners.onModelText({
          text: event.text,
          isFirst
        });
        player?.onText(event);
        break;
      case DownlinkKind.AUDIO:
        player?.onAudio(event.mp3);
        break;
      case DownlinkKind.GENERATION:
        player?.onGeneration(event.id);
        break;
      case DownlinkKind.INTERRUPTED:
        interrupt();
        break;
      case DownlinkKind.COMPLETE:
        player?.onComplete();
        break;
      case DownlinkKind.CONVERSATION:
        conversationId = event.id;
        break;
      default:
        break;
    }
  }

  function endError() {
    const { state } = machine;
    return state.kind === SessionKind.ENDED ? (state.failure ?? closedError()) : undefined;
  }

  return {
    async open() {
      const decoder = await deps.createDecoder(log);
      const disposed = endError();
      if (disposed) {
        decoder.free();
        throw disposed;
      }

      player = createReplyPlayer({
        now: deps.now,
        voice: deps.voice,
        speechKey: () => speechKey,
        speak: deps.speak,
        createDecoder: () => deps.createDecoder(log),
        log,
        decoder,
        playback,
        play: listeners.onAudio,
        flush: listeners.onFlush
      });
      machine.send({
        kind: SessionEventKind.CONNECT,
        next: newConnection()
      });
      await settled.promise;
      const failure = endError();
      if (failure) {
        await player.close();
        throw failure;
      }
    },
    async dispose() {
      machine.send({ kind: SessionEventKind.DISPOSE });
      await player?.close();
    },
    sendAudio(pcm16: Uint8Array) {
      const { state } = machine;
      if (isUnderway(state)) {
        question.onSpoken(pcm16);
        state.connection.sendAudio(pcm16);
      }
    },
    // False when there is no connection to take it. One being set up does, and sends it first thing
    sendFrame(jpeg: Uint8Array) {
      const { state } = machine;
      if (!isUnderway(state)) {
        return false;
      }

      state.connection.sendFrame(jpeg);
      return true;
    },
    // The conversation Google keeps this one in; undefined until its first turn is over
    get conversationId() {
      return conversationId;
    },
    // Goes on in a conversation that something else added to, so Live knows what was said there
    async continueIn(id: string) {
      conversationId = id;
      machine.send({
        kind: SessionEventKind.CONTINUE,
        next: newConnection()
      });

      if (isConnecting(machine.state)) {
        await settled.promise;
      }
    },
    // Says a voice's sample over the conversation; the reply it cuts into goes on after it
    async playSample(sample: VoiceSample) {
      const isOver = !isUnderway(machine.state);
      if (!player || isOver) {
        throw closedError();
      }

      await player.playSample(sample);
    },
    // Only this very one: another may be being said by now
    stopSample(sample: VoiceSample) {
      player?.stopSample(sample);
    }
  };
}
