/** A piece of a reply's text, and where its sound is in the reply's own audio. */
export interface TimedText {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
}

// The language only tunes abbreviations; the sentence marks of other scripts are known to all of them
const segmenter = new Intl.Segmenter("en", { granularity: "sentence" });

function timeAt({ fragments, offset }: { fragments: readonly TimedText[]; offset: number }) {
  let start = 0;
  for (const { text, startMs, endMs } of fragments) {
    const isInside = offset < start + text.length;
    if (isInside) {
      return startMs + ((endMs - startMs) * (offset - start)) / text.length;
    }

    start += text.length;
  }

  return fragments.at(-1)?.endMs ?? 0;
}

// What is left of the fragments once the first `offset` characters are taken
function dropText({ fragments, offset }: { fragments: readonly TimedText[]; offset: number }) {
  const startMs = timeAt({
    fragments,
    offset
  });
  const text = fragments
    .map(fragment => fragment.text)
    .join("")
    .slice(offset);
  const endMs = fragments.at(-1)?.endMs ?? startMs;
  return text.length > 0
    ? [
        {
          text,
          startMs,
          endMs
        }
      ]
    : [];
}

/**
 * Gathers a reply's fragments into whole sentences, each with its place in the reply's audio. A sentence
 * is given once the next one begins; `flush` gives the last.
 */
export function createSentenceSplitter() {
  let fragments: TimedText[] = [];

  function take(length: number) {
    const text = fragments.map(fragment => fragment.text).join("");
    const sentence = {
      text: text.slice(0, length).trim(),
      startMs: timeAt({
        fragments,
        offset: 0
      }),
      endMs: timeAt({
        fragments,
        offset: length
      })
    };
    fragments = dropText({
      fragments,
      offset: length
    });
    return sentence.text.length > 0 ? [sentence] : [];
  }

  return {
    push(fragment: TimedText) {
      if (fragment.text.length > 0) {
        fragments.push(fragment);
      }

      const text = fragments.map(each => each.text).join("");
      const whole = [...segmenter.segment(text)].slice(0, -1);
      return whole.flatMap(({ segment }) => take(segment.length));
    },
    flush: () => take(Number.POSITIVE_INFINITY)
  };
}
