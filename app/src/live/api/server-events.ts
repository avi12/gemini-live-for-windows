import { HANDLED_SERVER_FIELDS, type ServerMessage } from "@/live/api/protocol.ts";

export const SessionEventKind = {
  // Gemini is generating an answer: its audio or words follow
  ANSWERING: "answering",
  AUDIO: "audio",
  INTERRUPTED: "interrupted",
  USER_TEXT: "userText",
  MODEL_TEXT: "modelText",
  ANSWER_OVER: "answerOver",
  RESUME_HANDLE: "resumeHandle",
  GO_AWAY: "goAway"
} as const;

type SessionEvent =
  | {
      readonly kind:
        | typeof SessionEventKind.ANSWERING
        | typeof SessionEventKind.INTERRUPTED
        | typeof SessionEventKind.ANSWER_OVER;
    }
  | {
      readonly kind: typeof SessionEventKind.AUDIO;
      readonly pcm16: Uint8Array;
    }
  | {
      readonly kind: typeof SessionEventKind.USER_TEXT | typeof SessionEventKind.MODEL_TEXT;
      readonly text: string;
    }
  | {
      readonly kind: typeof SessionEventKind.RESUME_HANDLE;
      readonly handle: string;
    }
  | {
      readonly kind: typeof SessionEventKind.GO_AWAY;
      readonly timeLeft: string | undefined;
    };

function contentEvents(content: NonNullable<ServerMessage["serverContent"]>) {
  const events: SessionEvent[] = [];
  if (content.interrupted) {
    events.push({ kind: SessionEventKind.INTERRUPTED }, { kind: SessionEventKind.ANSWER_OVER });
  }

  const heard = content.inputTranscription?.text ?? "";
  const said = content.outputTranscription?.text ?? "";
  const hasHeard = heard.length > 0;
  const hasSaid = said.length > 0;
  const isAnswering = content.modelTurn !== undefined || hasSaid;
  if (isAnswering) {
    events.push({ kind: SessionEventKind.ANSWERING });
  }

  for (const part of content.modelTurn?.parts ?? []) {
    if (part.inlineData) {
      events.push({
        kind: SessionEventKind.AUDIO,
        pcm16: new Uint8Array(Buffer.from(part.inlineData.data, "base64"))
      });
    }
  }

  if (hasHeard) {
    events.push({
      kind: SessionEventKind.USER_TEXT,
      text: heard
    });
  }

  if (hasSaid) {
    events.push({
      kind: SessionEventKind.MODEL_TEXT,
      text: said
    });
  }

  return events;
}

// One message in the order it is followed: content (interrupt, audio, transcripts), then the resume
// handle, and last what may retire the socket, the end of an answer and goAway
export function toSessionEvents(message: ServerMessage) {
  const content = message.serverContent;
  const events = content ? contentEvents(content) : [];
  const update = message.sessionResumptionUpdate;
  const handle = update?.resumable ? update.newHandle : undefined;
  if (handle) {
    events.push({
      kind: SessionEventKind.RESUME_HANDLE,
      handle
    });
  }

  // Not at generationComplete: until the turn is complete the server takes it that the answer is still
  // being listened to, and can be interrupted (https://ai.google.dev/api/live, `turnComplete`)
  if (content?.turnComplete) {
    events.push({ kind: SessionEventKind.ANSWER_OVER });
  }

  if (message.goAway) {
    events.push({
      kind: SessionEventKind.GO_AWAY,
      timeLeft: message.goAway.timeLeft
    });
  }

  return events;
}

export function unhandledFields(message: ServerMessage) {
  return Object.keys(message).filter(field => !HANDLED_SERVER_FIELDS.has(field));
}
