import { ConnectionPhase } from "@/anonymous/session/connection/connection-phase.ts";
import {
  AnonymousError,
  AnonymousFailure,
  MAX_QUEUED_AUDIO_MS,
  MAX_QUEUED_FRAMES,
  MIC_BYTES_PER_MS
} from "@/anonymous/session/constants.ts";
import {
  buildMicChunk,
  buildMicConfig,
  buildPlaybackReport,
  buildVideoConfig,
  buildVideoFrame,
  createInputCounter,
  type UplinkMessage
} from "@/anonymous/session/uplink-messages.ts";
import { createQueue } from "@/lib/state/queue.ts";
import type { LogSink } from "@/live/ports.ts";

const InputKind = {
  AUDIO: "audio",
  FRAME: "frame",
  REPORT: "report"
} as const;

interface AudioInput {
  readonly kind: typeof InputKind.AUDIO;
  readonly pcm16: Uint8Array;
  // Said before, on a connection that is gone. It comes all at once, and is no sign of a slow network
  readonly isRepeated?: boolean;
}

interface FrameInput {
  readonly kind: typeof InputKind.FRAME;
  readonly jpeg: Uint8Array;
  readonly atMs: number;
}

interface ReportInput {
  readonly kind: typeof InputKind.REPORT;
  readonly report: readonly unknown[];
}

// What waits for its POST. It is made a message only as it goes up: each connection counts its own
// inputs, and what one did not send another can
export type UplinkInput = AudioInput | FrameInput | ReportInput;

function audioMsOf(input: UplinkInput) {
  return input.kind === InputKind.AUDIO ? input.pcm16.length / MIC_BYTES_PER_MS : 0;
}

function backlogMsOf(input: UplinkInput) {
  const isRepeated = input.kind === InputKind.AUDIO && input.isRepeated;
  return isRepeated ? 0 : audioMsOf(input);
}

/** What the last connection did not send, with a question asked again in place of the sound among it. */
export function withQuestion({
  unsent,
  question
}: {
  unsent: readonly UplinkInput[];
  question: readonly Uint8Array[];
}) {
  const inputs: readonly UplinkInput[] = [
    ...unsent.filter(({ kind }) => kind !== InputKind.AUDIO),
    ...question.map(pcm16 => ({
      kind: InputKind.AUDIO,
      pcm16,
      isRepeated: true
    }))
  ];
  return inputs;
}

function framesOf(input: UplinkInput) {
  return input.kind === InputKind.FRAME ? 1 : 0;
}

function sumOf({ inputs, sizeOf }: { inputs: readonly UplinkInput[]; sizeOf: (input: UplinkInput) => number }) {
  return inputs.reduce((sum, input) => sum + sizeOf(input), 0);
}

// The oldest of a kind go until no more than `most` of it is left
function keepNewest({
  inputs,
  sizeOf,
  most
}: {
  inputs: readonly UplinkInput[];
  sizeOf: (input: UplinkInput) => number;
  most: number;
}) {
  let excess =
    sumOf({
      inputs,
      sizeOf
    }) - most;
  return inputs.filter(input => {
    const size = sizeOf(input);
    const isKept = size === 0 || excess <= 0;
    if (!isKept) {
      excess -= size;
    }

    return isKept;
  });
}

/**
 * What one connection sends, in order and one POST at a time. It waits here while the connection opens,
 * so what is said meanwhile is not lost; `start` sends it once the connection is live.
 */
export function createUplink({
  now,
  log,
  phase,
  post,
  onFailure
}: {
  now: () => number;
  log: LogSink;
  phase: () => ConnectionPhase;
  post: (messages: readonly UplinkMessage[]) => Promise<void>;
  onFailure: (error: unknown) => void;
}) {
  const nextInputId = createInputCounter();
  const posts = createQueue();
  let waiting: readonly UplinkInput[] = [];
  let hasMicConfig = false;
  let hasVideoConfig = false;

  function messagesOfAudio({ pcm16 }: AudioInput) {
    const config = hasMicConfig ? [] : [buildMicConfig(nextInputId())];
    hasMicConfig = true;
    return [
      ...config,
      buildMicChunk({
        inputId: nextInputId(),
        pcm16
      })
    ];
  }

  function messagesOfFrame({ jpeg, atMs }: FrameInput) {
    const config = hasVideoConfig ? [] : [buildVideoConfig(nextInputId())];
    hasVideoConfig = true;
    return [
      ...config,
      buildVideoFrame({
        inputId: nextInputId(),
        jpeg,
        atMs
      })
    ];
  }

  function messagesOf(input: UplinkInput) {
    switch (input.kind) {
      case InputKind.AUDIO:
        return messagesOfAudio(input);
      case InputKind.FRAME:
        return messagesOfFrame(input);
      default:
        return [
          buildPlaybackReport({
            inputId: nextInputId(),
            report: input.report
          })
        ];
    }
  }

  // All that waits goes up together, so most of the turns asked for find nothing left to do
  async function postWaiting() {
    const canPost = waiting.length > 0 && phase() === ConnectionPhase.LIVE;
    if (!canPost) {
      return;
    }

    const inputs = waiting;
    waiting = [];
    const messages = inputs.flatMap(messagesOf);
    const audioMs = sumOf({
      inputs,
      sizeOf: audioMsOf
    });
    const frames = sumOf({
      inputs,
      sizeOf: framesOf
    });
    // One line per POST (no audio bytes), so a server-side close can be matched to what went up
    log(`anonymous uplink: ${messages.length} message(s), ${Math.round(audioMs)} ms of audio, ${frames} frame(s)`);
    await post(messages);
  }

  function flush() {
    void posts.run(postWaiting).catch(onFailure);
  }

  // Newest frames matter most, so the oldest go first. So does the oldest speech, for as long as nothing
  // can go up, which is no failure. On an open connection a mic backlog cannot be thinned without gaps in
  // the speech, so it ends the connection, and the next one takes the speech over
  function trim() {
    waiting = keepNewest({
      inputs: waiting,
      sizeOf: framesOf,
      most: MAX_QUEUED_FRAMES
    });
    const audioMs = sumOf({
      inputs: waiting,
      sizeOf: backlogMsOf
    });
    const isStuck = audioMs > MAX_QUEUED_AUDIO_MS && phase() === ConnectionPhase.LIVE;
    if (isStuck) {
      onFailure(new AnonymousError(AnonymousFailure.SEND_REFUSED, "uplink backlog"));
      return;
    }

    waiting = keepNewest({
      inputs: waiting,
      sizeOf: backlogMsOf,
      most: MAX_QUEUED_AUDIO_MS
    });
  }

  function enqueue(...inputs: readonly UplinkInput[]) {
    waiting = [...waiting, ...inputs];
    trim();
    flush();
  }

  return {
    start: flush,
    sendAudio: (pcm16: Uint8Array) =>
      enqueue({
        kind: InputKind.AUDIO,
        pcm16
      }),
    sendFrame: (jpeg: Uint8Array) =>
      enqueue({
        kind: InputKind.FRAME,
        jpeg,
        atMs: now()
      }),
    sendReport: (report: readonly unknown[]) =>
      enqueue({
        kind: InputKind.REPORT,
        report
      }),
    /** Gives up what never went up, for the connection that takes over; a report is about a reply of this one. */
    giveUp() {
      const unsent = waiting.filter(({ kind }) => kind !== InputKind.REPORT);
      waiting = [];
      return unsent;
    },
    /** Sends what another connection gave up. */
    takeOver: (unsent: readonly UplinkInput[]) => enqueue(...unsent)
  };
}
