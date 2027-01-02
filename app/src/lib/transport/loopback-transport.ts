import type { Transport } from "@gemini-live/messaging";

// Two transports wired to each other in one process: what `first` posts, `second` receives, as a
// JSON copy, the way every other channel (the pages' bridge, the single-instance socket) carries it
export function createLoopback() {
  const listeners = {
    first: new Set<(envelope: unknown) => void>(),
    second: new Set<(envelope: unknown) => void>()
  };

  function endpoint({ from, to }: { from: "first" | "second"; to: "first" | "second" }) {
    const transport = {
      post(envelope) {
        const frame = JSON.stringify(envelope);
        queueMicrotask(() => {
          for (const receive of listeners[to]) {
            receive(JSON.parse(frame));
          }
        });
      },
      listen(receive) {
        listeners[from].add(receive);
      }
    } satisfies Transport;
    return transport;
  }

  return {
    first: endpoint({
      from: "first",
      to: "second"
    }),
    second: endpoint({
      from: "second",
      to: "first"
    })
  };
}
