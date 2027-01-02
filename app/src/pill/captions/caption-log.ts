import type { PillLine, PillLink } from "@gemini-live/protocol/view";

import type { FoundLink, LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import { findLinks, shortTitle } from "@/pill/captions/link-extractor.ts";
import type { ExtractedLink } from "@/pill/captions/link-extractor.ts";
import { faviconUri, isSearchPage } from "@/pill/captions/link-kind.ts";

export const MAX_LINES = 6;
const LINE_ID_PREFIX = "line-";
const LINK_ID_PREFIX = "link-";

interface CaptionLogOptions {
  onChange: () => void;
  onLinkAdded?: (link: PillLink) => void;
}

// As the engine reports them
type Words = Pick<Extract<LiveEvent, { kind: typeof LiveEventKind.TRANSCRIPT }>, "utterance" | "text" | "isUser">;

interface Entry {
  readonly line: PillLine;
  // The utterance it shows; none for a note, nor for words that came whole
  readonly utterance?: number | undefined;
}

function createIdSource() {
  let nextId = 0;
  return function takeId(prefix: string) {
    const id = `${prefix}${nextId}`;
    nextId += 1;
    return id;
  };
}

function createLineBook(takeId: (prefix: string) => string) {
  let entries: readonly Entry[] = [];

  function append({ utterance, ...words }: Omit<PillLine, "id"> & Pick<Entry, "utterance">) {
    const added = [
      ...entries,
      {
        utterance,
        line: {
          id: takeId(LINE_ID_PREFIX),
          ...words
        }
      }
    ];
    entries = added.slice(-MAX_LINES);
  }

  return {
    get lines() {
      return entries.map(({ line }) => line);
    },
    clear() {
      entries = [];
    },
    append,
    // Each utterance has one line, which its words stay in wherever it stands by now: what the person
    // said may be written down only once Gemini answers
    show({ utterance, text, isUser }: Words) {
      const isShown = utterance !== undefined && entries.some(entry => entry.utterance === utterance);
      if (!isShown) {
        append({
          utterance,
          text,
          isUser,
          isNote: false
        });
        return;
      }

      entries = entries.map(entry => {
        const isRevised = entry.utterance === utterance;
        if (!isRevised) {
          return entry;
        }

        return {
          ...entry,
          line: {
            ...entry.line,
            text
          }
        };
      });
    }
  };
}

function createLinkBook({
  takeId,
  onLinkAdded
}: {
  takeId: (prefix: string) => string;
  onLinkAdded: CaptionLogOptions["onLinkAdded"];
}) {
  let links: readonly PillLink[] = [];
  const addresses = new Set<string>();

  return {
    get links() {
      return links;
    },
    clear() {
      links = [];
      addresses.clear();
    },
    add(found: readonly ExtractedLink[]) {
      for (const link of found) {
        const key = link.uri.toLowerCase();
        const isNew = URL.canParse(link.uri) && !addresses.has(key);
        if (!isNew) {
          continue;
        }

        addresses.add(key);
        const added: PillLink = {
          id: takeId(LINK_ID_PREFIX),
          title: link.title,
          uri: link.uri,
          address: shortTitle(link.uri),
          isSearch: link.isSearch || isSearchPage(link.uri),
          faviconUri: faviconUri(link.uri)
        };
        links = [...links, added];
        onLinkAdded?.(added);
      }
    },
    // Gives a link the page's own title, once it is known; a link no longer shown is left alone
    retitle({ id, title }: Pick<PillLink, "id" | "title">) {
      const isShown = links.some(link => link.id === id);
      if (!isShown) {
        return false;
      }

      links = links.map(link => {
        const isRetitled = link.id === id;
        if (!isRetitled) {
          return link;
        }

        return {
          ...link,
          title
        };
      });
      return true;
    }
  };
}

// What the caption card says: the last few lines of transcript and every link Gemini mentioned.
// Each line keeps its id, so the window can fade a new one in while the current one updates.
export function createCaptionLog({ onChange, onLinkAdded }: CaptionLogOptions) {
  const takeId = createIdSource();
  const lineBook = createLineBook(takeId);
  const linkBook = createLinkBook({
    takeId,
    onLinkAdded
  });

  return {
    get lines() {
      return lineBook.lines;
    },
    get links() {
      return linkBook.links;
    },
    clear() {
      lineBook.clear();
      linkBook.clear();
      onChange();
    },
    show(words: Words) {
      lineBook.show(words);

      if (!words.isUser) {
        linkBook.add(findLinks(words.text));
      }

      onChange();
    },
    showLinks(found: readonly FoundLink[]) {
      linkBook.add(
        found.map(link => ({
          ...link,
          isSearch: false
        }))
      );
      onChange();
    },
    retitle(options: Pick<PillLink, "id" | "title">) {
      const isChanged = linkBook.retitle(options);
      if (isChanged) {
        onChange();
      }
    },
    // A line of our own, like why the session ended, shown on Gemini's side
    addNote(text: string) {
      lineBook.append({
        text,
        isUser: false,
        isNote: true
      });
      onChange();
    }
  };
}

export type CaptionLog = ReturnType<typeof createCaptionLog>;
