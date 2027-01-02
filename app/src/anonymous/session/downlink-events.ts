import { MS_PER_SECOND, NANOS_PER_MS, SETUP_ANSWER } from "@/anonymous/session/constants.ts";
import type { TimedText } from "@/anonymous/speech/sentences.ts";

export const DownlinkKind = {
  STARTED: "started",
  USER_TEXT: "userText",
  MODEL_TEXT: "modelText",
  AUDIO: "audio",
  GENERATION: "generation",
  LOOKUP: "lookup",
  INTERRUPTED: "interrupted",
  COMPLETE: "complete",
  CONVERSATION: "conversation",
  STATUS: "status",
  CLOSE: "close"
} as const;
export type DownlinkKind = (typeof DownlinkKind)[keyof typeof DownlinkKind];

export type DownlinkEvent =
  | { readonly kind: typeof DownlinkKind.STARTED }
  // The user's words so far (the server sends them cumulatively), and whether they are final
  | {
      readonly kind: typeof DownlinkKind.USER_TEXT;
      readonly text: string;
      readonly isFinal: boolean;
    }
  // A fragment of Gemini's words, and where its sound is in the reply's audio
  | ({ readonly kind: typeof DownlinkKind.MODEL_TEXT } & TimedText)
  | {
      readonly kind: typeof DownlinkKind.AUDIO;
      readonly mp3: Uint8Array;
    }
  | {
      readonly kind: typeof DownlinkKind.GENERATION;
      readonly id: string;
    }
  // Gemini goes and looks something up: the reply under way only says so, and the answer is the next one
  | { readonly kind: typeof DownlinkKind.LOOKUP }
  | { readonly kind: typeof DownlinkKind.INTERRUPTED }
  | { readonly kind: typeof DownlinkKind.COMPLETE }
  // The conversation the turn just over was saved in
  | {
      readonly kind: typeof DownlinkKind.CONVERSATION;
      readonly id: string;
    }
  | {
      readonly kind: typeof DownlinkKind.STATUS;
      readonly code: number;
      readonly text: string;
    }
  | { readonly kind: typeof DownlinkKind.CLOSE };

// Message layout: docs/live-transcript-wire.md. Each step tolerates a missing branch, since the
// layout is reverse-engineered and a shape this does not know is skipped, never thrown on.
function path(...indexes: number[]) {
  return function follow(value: unknown) {
    let current = value;
    for (const index of indexes) {
      if (!Array.isArray(current)) {
        return undefined;
      }

      const next: unknown = current[index];
      current = next;
    }

    return current;
  };
}

// A message that is a status carries it under this key instead of the usual array layout
export const STATUS_KEY = "__sm__";
const STATUS_FIELD = "status";

const messageBodyOf = path(1);
const messageHeadOf = path(0);
const inputAckOf = path(5);
const setupAnswerOf = path(1, 0);
const userPartialOf = path(7, 0, 0);
const userFinalOf = path(7, 1, 0);
const generationOf = path(1, 0, 3);
const audioOf = path(1, 1, 0);
const modelTextOf = path(1, 5, 0);
const modelTextStartOf = path(1, 5, 1);
const modelTextEndOf = path(1, 5, 2);
const secondsOf = path(0);
const nanosOf = path(1);
const toolEventsOf = path(3, 0);
const toolEventCodeOf = path(0);
// Seen with "google_search:search" and nothing else so far (signed out, 2027-01-01)
const TOOL_STARTED = 30;
const interruptedOf = path(1, 3);
const completeOf = path(1, 2);
const conversationOf = path(6, 0, 2, 0, 0);
const CONVERSATION_PREFIX = "c_";
const statusCodeOf = path(0, 0, 0);
const statusTextOf = path(0, 0, 1);

function isStarted(message: unknown) {
  const inner = messageBodyOf(message);
  const isAnswer = Array.isArray(inner) && inner.length === 1 && setupAnswerOf(message) === SETUP_ANSWER;
  const isBareStart = Boolean(messageHeadOf(message)) && !inner;
  return isAnswer || isBareStart;
}

function userTextFrom(body: unknown) {
  const partial = userPartialOf(body);
  if (typeof partial === "string") {
    return {
      text: partial,
      isFinal: false
    };
  }

  const final = userFinalOf(body);
  return typeof final === "string"
    ? {
        text: final,
        isFinal: true
      }
    : undefined;
}

function fieldOf(name: string) {
  return function read(value: unknown) {
    if (typeof value !== "object" || value === null) {
      return undefined;
    }

    return Object.entries(value).find(([key]) => key === name)?.[1];
  };
}

function statusFrom(message: object) {
  const status = fieldOf(STATUS_FIELD)(fieldOf(STATUS_KEY)(message));
  const code = statusCodeOf(status);
  const text = statusTextOf(status);
  return {
    kind: DownlinkKind.STATUS,
    code: typeof code === "number" ? code : 0,
    text: typeof text === "string" ? text : ""
  } satisfies DownlinkEvent;
}

// A duration is ["<seconds>", nanos], and leaves out what is zero
function durationMs(duration: unknown) {
  const seconds = Number(secondsOf(duration) ?? 0);
  const nanos = Number(nanosOf(duration) ?? 0);
  const total = seconds * MS_PER_SECOND + nanos / NANOS_PER_MS;
  return Number.isFinite(total) ? total : 0;
}

function hasLookupStarted(body: unknown) {
  const events = toolEventsOf(body);
  return Array.isArray(events) && events.some(event => toolEventCodeOf(event) === TOOL_STARTED);
}

function eventsOfBody(body: unknown) {
  const events: DownlinkEvent[] = [];
  const user = userTextFrom(body);
  if (user) {
    events.push({
      kind: DownlinkKind.USER_TEXT,
      ...user
    });
  }

  const generation = generationOf(body);
  if (typeof generation === "string" || typeof generation === "number") {
    events.push({
      kind: DownlinkKind.GENERATION,
      id: String(generation)
    });
  }

  const audio = audioOf(body);
  if (typeof audio === "string") {
    events.push({
      kind: DownlinkKind.AUDIO,
      mp3: new Uint8Array(Buffer.from(audio, "base64"))
    });
  }

  const text = modelTextOf(body);
  if (typeof text === "string") {
    const startMs = durationMs(modelTextStartOf(body));
    events.push({
      kind: DownlinkKind.MODEL_TEXT,
      text,
      startMs,
      endMs: Math.max(startMs, durationMs(modelTextEndOf(body)))
    });
  }

  if (hasLookupStarted(body)) {
    events.push({ kind: DownlinkKind.LOOKUP });
  }

  if (interruptedOf(body)) {
    events.push({ kind: DownlinkKind.INTERRUPTED });
  }

  if (completeOf(body)) {
    events.push({ kind: DownlinkKind.COMPLETE });
  }

  const conversation = conversationOf(body);
  const isConversation = typeof conversation === "string" && conversation.startsWith(CONVERSATION_PREFIX);
  if (isConversation) {
    events.push({
      kind: DownlinkKind.CONVERSATION,
      id: conversation
    });
  }

  return events;
}

function eventsOfMessage(message: unknown) {
  if (typeof message === "object" && message !== null && STATUS_KEY in message) {
    return [statusFrom(message)];
  }

  if (isStarted(message)) {
    return [{ kind: DownlinkKind.STARTED }] satisfies DownlinkEvent[];
  }

  // An input ack ([["<seq>",1]] at message[5]) carries nothing to act on
  if (inputAckOf(message)) {
    return [];
  }

  return eventsOfBody(messageBodyOf(message));
}

/** What one `[arrayId, payload]` pair of the downlink means. */
export function eventsOfPayload(payload: unknown) {
  const head = messageHeadOf(payload);
  if (head === "noop") {
    return [];
  }

  if (head === "close") {
    return [{ kind: DownlinkKind.CLOSE }] satisfies DownlinkEvent[];
  }

  const messages: unknown[] = Array.isArray(payload) ? payload : [payload];
  return messages.flatMap(eventsOfMessage);
}
