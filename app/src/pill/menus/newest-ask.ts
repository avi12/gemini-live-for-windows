// By who is asked: the list of microphones, a conversation's camera. Each goes when they do
const newestAsks = new WeakMap<object, AbortController>();

/**
 * For what is asked anew while the last answer is still on its way, and only the newest one counts.
 * The signal is aborted once `answerer` is asked again, so a late answer is known as one to drop.
 */
export function askAnew(answerer: object) {
  newestAsks.get(answerer)?.abort();
  const ask = new AbortController();
  newestAsks.set(answerer, ask);
  return ask.signal;
}
