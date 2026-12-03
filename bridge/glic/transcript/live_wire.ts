// Transcript from the Live wire. Glic's caption overlay labels some of Gemini's own speech "You:"
// (the "Let me check on that" filler before a tool call, sometimes whole answers), but the Live
// channel itself never confuses the two: the user's words arrive as the server's input
// transcription and Gemini's as its output transcription. So read them off the wire. Frame layout:
// docs/live-transcript-wire.md.
import { z } from "@gemini-live/protocol/zod";

import { Direction } from "@/glic/glic_protocol";
import type { Installation } from "@/shared/installation";

import { downlinkHandoverSchema, tapLiveDownlinks } from "./downlink_tap";
import { type Utterance, utteranceSchema } from "./transcript";

/** What the wire hands a newer bridge: the session's utterances so far and the downlinks it follows. */
export const wireHandoverSchema = z.object({
  utterances: z.array(utteranceSchema),
  openUser: z.number().int(),
  unfinishedUser: z.number().int(),
  openAssistant: z.number().int(),
  hasWireSeen: z.boolean(),
  replyDueAt: z.number().nullable(),
  toolAnswerDueAt: z.number().nullable(),
  downlinks: downlinkHandoverSchema
});
type WireHandover = z.infer<typeof wireHandoverSchema>;

// Live can hang without showing anything: the user's words are transcribed, the mic keeps
// streaming, yet Gemini never answers - at once, or after starting a tool such as its search.
const NO_REPLY_MS = 12_000;
const NO_TOOL_ANSWER_MS = 45_000;
/** A tool event names what it runs, such as "google_search:search". */
const TOOL_NAME = /^[a-z_]+:[a-z_]+$/i;

/** Field indexes in a server message, MSG. */
enum MsgField {
  SEQ = 0,
  SERVER_CONTENT = 1,
  STATUS = 3,
  INPUT_TRANSCRIPTION = 7
}

/** Field indexes in MSG[ServerContent]. */
enum ContentField {
  AUDIO_CONFIG = 0,
  GENERATION_COMPLETE = 2,
  INTERRUPTED = 3,
  OUTPUT_TRANSCRIPTION = 5
}

/** The first string anywhere in a nested array, depth first. */
function firstString(value: unknown) {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    if (typeof current === "string") {
      return current;
    }

    if (Array.isArray(current)) {
      pending.push(...[...current].reverse());
    }
  }
  return null;
}

/** Whether any string in a nested array names a tool. */
function namesTool(value: unknown) {
  const pending: unknown[] = [value];
  while (pending.length > 0) {
    const current = pending.pop();
    const isToolName = typeof current === "string" && TOOL_NAME.test(current);
    if (isToolName) {
      return true;
    }

    if (Array.isArray(current)) {
      pending.push(...current);
    }
  }

  return false;
}

/**
 * Follows every Live downlink Glic opens and hands `relay` each utterance as it grows, keyed by
 * its index in the session.
 */
export function tapLiveTranscript({
  installation,
  relay,
  handover
}: {
  installation: Installation;
  relay: (index: number, utterance: Utterance) => void;
  handover: WireHandover | undefined;
}) {
  /** Utterances in the order the wire opened them; the array index is the transcript index. */
  let utterances: Utterance[] = handover?.utterances ?? [];
  /** Index of the user utterance still being transcribed, or -1. */
  let openUser = handover?.openUser ?? -1;
  /** A user utterance Gemini's reply closed before its final transcript arrived, or -1. */
  let unfinishedUser = handover?.unfinishedUser ?? -1;
  /** Index of the Gemini utterance still being spoken, or -1. */
  let openAssistant = handover?.openAssistant ?? -1;
  let hasWireSeen = handover?.hasWireSeen ?? false;
  /** When a reply to the user's words is overdue; null once Gemini responds. */
  let replyDueAt: number | null = handover?.replyDueAt ?? null;
  /** When the answer after a tool call is overdue; null once it starts. */
  let toolAnswerDueAt: number | null = handover?.toolAnswerDueAt ?? null;

  function utteranceAt(index: number) {
    const utterance = utterances[index];
    if (utterance === undefined) {
      throw new Error(`No utterance at index ${index}`);
    }

    return utterance;
  }

  function relayUtterance(index: number) {
    relay(index, utteranceAt(index));
  }

  /** Opens a new utterance; its index. */
  function openUtterance(direction: Direction) {
    return (
      utterances.push({
        direction,
        text: ""
      }) - 1
    );
  }

  /** The user utterance an input transcript belongs to: the open one, or else a new one. */
  function inputUtterance(isFinal: boolean) {
    if (openUser >= 0) {
      return openUser;
    }

    const isClosingUserUtterance = isFinal && unfinishedUser >= 0;
    // A late final belongs to the utterance Gemini's reply closed, not to a new one.
    if (isClosingUserUtterance) {
      return unfinishedUser;
    }

    return openUtterance(Direction.USER);
  }

  /**
   * Input transcription, MSG[7]: the user's whole utterance so far, `[[text]]` while partial and
   * `[null, [text]]` once final. Cumulative, so it replaces; the final one closes the utterance.
   */
  function onInputTranscript(field: unknown[]) {
    const text = firstString(field);
    if (text === null) {
      return;
    }

    const isFinal = field[0] === null;
    const index = inputUtterance(isFinal);
    utteranceAt(index).text = text;
    openUser = isFinal ? -1 : index;
    unfinishedUser = -1;
    replyDueAt = Date.now() + NO_REPLY_MS;
    relayUtterance(index);
  }

  /**
   * Output transcription, MSG[1][5] = [fragment, startTime, endTime, first]: one piece of what
   * Gemini is saying, `first` = 1 on a generation's opening fragment. Appended.
   */
  function onOutputTranscript(field: unknown[]) {
    const [fragment, , , first] = field;
    if (typeof fragment !== "string") {
      return;
    }

    const isNewAssistantUtterance = openAssistant < 0 || first === 1;
    if (isNewAssistantUtterance) {
      openAssistant = openUtterance(Direction.ASSISTANT);
      // Gemini answering means the user's turn is over, even if its final transcript never came.
      unfinishedUser = openUser;
      openUser = -1;
    }

    utteranceAt(openAssistant).text += fragment;
    relayUtterance(openAssistant);
  }

  /**
   * Routes one server message. MSG = [seq, serverContent, ...]; inside serverContent, [5] is the
   * output transcription, [2] generation complete and [3] interrupted (barge-in) - both of which
   * end Gemini's utterance. Audio and acks are otherwise ignored, but any serverContent or tool
   * status means Gemini is responding. A tool's answer comes as a new generation, which opens with
   * its audio config ([0]), so a tool call is awaited until then or until the user barges in.
   */
  function onServerMessage(msg: unknown) {
    const isNotSequencedMessage = !Array.isArray(msg) || typeof msg[MsgField.SEQ] !== "string";
    if (isNotSequencedMessage) {
      return;
    }

    const input: unknown = msg[MsgField.INPUT_TRANSCRIPTION];
    if (Array.isArray(input)) {
      hasWireSeen = true;
      onInputTranscript(input);
    }

    const status: unknown = msg[MsgField.STATUS];
    if (Array.isArray(status)) {
      replyDueAt = null;

      if (namesTool(status)) {
        toolAnswerDueAt = Date.now() + NO_TOOL_ANSWER_MS;
      }
    }

    const content: unknown = msg[MsgField.SERVER_CONTENT];
    if (!Array.isArray(content)) {
      return;
    }

    replyDueAt = null;
    const isToolOver = content[ContentField.AUDIO_CONFIG] != null || content[ContentField.INTERRUPTED] != null;
    if (isToolOver) {
      toolAnswerDueAt = null;
    }

    const output: unknown = content[ContentField.OUTPUT_TRANSCRIPTION];
    if (Array.isArray(output)) {
      hasWireSeen = true;
      onOutputTranscript(output);
    }

    const isTurnEnded = content[ContentField.GENERATION_COMPLETE] != null || content[ContentField.INTERRUPTED] != null;
    if (isTurnEnded) {
      openAssistant = -1;
    }
  }

  const tap = tapLiveDownlinks({
    installation,
    onServerMessage,
    handover: handover?.downlinks
  });

  return {
    handOver: () => ({
      utterances,
      openUser,
      unfinishedUser,
      openAssistant,
      hasWireSeen,
      replyDueAt,
      toolAnswerDueAt,
      downlinks: tap.handOver()
    }),
    reset() {
      utterances = [];
      openUser = -1;
      unfinishedUser = -1;
      openAssistant = -1;
      replyDueAt = null;
      toolAnswerDueAt = null;
    },
    seen: () => hasWireSeen,
    overdueAt: () => replyDueAt ?? toolAnswerDueAt
  };
}
