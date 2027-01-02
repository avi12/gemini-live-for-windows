export interface DownlinkArray {
  readonly id: number;
  readonly payload: unknown;
}

const LENGTH_END = "\n";

/**
 * Splits the downlink body, repeated `<length>\n<json>` with the length in UTF-16 units, into its
 * `[arrayId, payload]` pairs. A chunk may arrive split across reads: what is not whole yet waits
 * for the next push.
 */
export function createDownlinkParser() {
  let rest = "";

  return {
    push(text: string) {
      rest += text;
      const arrays: DownlinkArray[] = [];

      for (;;) {
        const lengthEnd = rest.indexOf(LENGTH_END);
        if (lengthEnd < 0) {
          break;
        }

        const start = lengthEnd + LENGTH_END.length;
        const stop = start + Number(rest.slice(0, lengthEnd));
        if (Number.isNaN(stop)) {
          throw new SyntaxError("downlink length is not a number");
        }

        if (rest.length < stop) {
          break;
        }

        const chunk: unknown = JSON.parse(rest.slice(start, stop));
        rest = rest.slice(stop);

        if (!Array.isArray(chunk)) {
          continue;
        }

        for (const pair of chunk) {
          if (Array.isArray(pair) && typeof pair[0] === "number") {
            arrays.push({
              id: pair[0],
              payload: pair[1]
            });
          }
        }
      }

      return arrays;
    }
  };
}
