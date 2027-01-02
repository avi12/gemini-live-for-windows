/** The text's JSON, or undefined when it is not JSON; the caller checks the shape */
export function parseJson(text: string) {
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed;
  } catch {
    return undefined;
  }
}
