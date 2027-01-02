import type { FoundLink } from "@/contracts/live-engine.ts";
import { parseJson } from "@/lib/json.ts";

export interface TextAnswer {
  readonly text: string;
  readonly links: readonly FoundLink[];
  // The conversation the answer was kept in
  readonly conversationId: string;
}

const ENVELOPE = "wrb.fr";
// Stands in the text where the page draws a card (the weather, a list of events)
const CARD_PLACEHOLDER = /^https?:\/\/googleusercontent\.com\/\S+$/gmu;
const MARKDOWN_LINK = /\[(?<title>[^\]]+)\]\((?<uri>https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/gu;
// Emphasis hugs its words, so a lone asterisk (2 * 3) stays
const MARKDOWN_EMPHASIS = /(?<mark>\*{1,3}|__)(?=\S)(?<words>[^\n]*?\S)\k<mark>/gu;
const MARKDOWN_MARKS = /`|^#{1,6}\s+/gmu;
const LIST_BULLET = /^[ \t]*[*-][ \t]+/gmu;
const BLANK_LINES = /\n{3,}/gu;
const WEB_ADDRESS = /^https?:\/\//u;

// The layout is reverse-engineered: a missing branch is skipped, never thrown on
function valueAt({ value, path }: { value: unknown; path: readonly number[] }) {
  let current = value;
  for (const index of path) {
    if (!Array.isArray(current)) {
      return undefined;
    }

    const next: unknown = current[index];
    current = next;
  }

  return current;
}

function textAt(given: { value: unknown; path: readonly number[] }) {
  const found = valueAt(given);
  return typeof found === "string" ? found : "";
}

const CONVERSATION_PATH = [1, 0];
const CANDIDATE_PATH = [4, 0];
const TEXT_PATH = [1, 0];
// What the answer looked up on the way: each step holds its pages
const STEPS_PATH = [37, 1];
const PAGES_PATH = [7];
const PAGE_URI_PATH = [1];
const PAGE_TITLE_PATH = [2];

function listAt(given: { value: unknown; path: readonly number[] }) {
  const found = valueAt(given);
  const list: unknown[] = Array.isArray(found) ? found : [];
  return list;
}

function linksInText(text: string) {
  return [...text.matchAll(MARKDOWN_LINK)].map(({ groups = {} }) => ({
    title: groups["title"] ?? "",
    uri: groups["uri"] ?? ""
  }));
}

function pagesLookedUp(candidate: unknown) {
  return listAt({
    value: candidate,
    path: STEPS_PATH
  })
    .flatMap(step =>
      listAt({
        value: step,
        path: PAGES_PATH
      })
    )
    .map(page => ({
      title: textAt({
        value: page,
        path: PAGE_TITLE_PATH
      }),
      uri: textAt({
        value: page,
        path: PAGE_URI_PATH
      })
    }))
    .filter(({ title, uri }) => title.length > 0 && WEB_ADDRESS.test(uri));
}

// The pages the answer names come first; the ones it only read are shown when it names none
function linksOf({ text, candidate }: { text: string; candidate: unknown }) {
  const named = linksInText(text);
  const found = named.length > 0 ? named : pagesLookedUp(candidate);
  return [...new Map(found.map(link => [link.uri, link] as const)).values()];
}

/** The answer's words without the marks a page would have drawn. */
export function plainText(text: string) {
  return text
    .replaceAll(CARD_PLACEHOLDER, "")
    .replaceAll(MARKDOWN_LINK, "$1")
    .replaceAll(LIST_BULLET, "")
    .replaceAll(MARKDOWN_EMPHASIS, "$<words>")
    .replaceAll(MARKDOWN_MARKS, "")
    .replaceAll(BLANK_LINES, "\n\n")
    .trim();
}

function envelopesOf(line: string) {
  const parsed = line.startsWith("[[") ? parseJson(line) : undefined;
  const entries: unknown[] = Array.isArray(parsed) ? parsed : [];
  return entries.flatMap(entry => {
    const isAnswer =
      textAt({
        value: entry,
        path: [0]
      }) === ENVELOPE;
    const payload = textAt({
      value: entry,
      path: [2]
    });
    const hasAnswer = isAnswer && payload.length > 0;
    return hasAnswer ? [parseJson(payload)] : [];
  });
}

/** The finished answer in a response's body: each part repeats the answer so far, so the last has it all. */
export function parseTextAnswer(body: string) {
  let answer: TextAnswer | undefined;
  for (const payload of body.split("\n").flatMap(envelopesOf)) {
    const candidate = valueAt({
      value: payload,
      path: CANDIDATE_PATH
    });
    const text = textAt({
      value: candidate,
      path: TEXT_PATH
    });
    if (text.length > 0) {
      answer = {
        text: plainText(text),
        links: linksOf({
          text,
          candidate
        }),
        conversationId: textAt({
          value: payload,
          path: CONVERSATION_PATH
        })
      };
    }
  }

  return answer;
}
