import type { Transport } from "@gemini-live/messaging";

import { parseJson } from "@/lib/parse-json.ts";

// Hands a frame's envelope on; text that is not JSON is dropped
function deliver({ json, receive }: { json: string; receive: ((envelope: unknown) => void) | undefined }) {
  const envelope = parseJson(json);
  if (envelope === undefined) {
    return;
  }

  receive?.(envelope);
}

// One messaging transport that outlives the channel under it. A host builds its WebView2 control
// again after a browser crash, and the messenger (which allows one listener per message) must keep
// its handlers: the transport stays, and attach() points it at the new control.
export function createSwitchableTransport() {
  let sendJson: ((json: string) => void) | undefined;
  let receiveEnvelope: ((envelope: unknown) => void) | undefined;

  const transport: Transport = {
    post(envelope) {
      sendJson?.(JSON.stringify(envelope));
    },
    listen(receive) {
      receiveEnvelope = receive;
    }
  };

  function attach(send: (json: string) => void) {
    sendJson = send;
  }

  function detach() {
    sendJson = undefined;
  }

  function receive(json: string) {
    deliver({
      json,
      receive: receiveEnvelope
    });
  }

  return {
    transport,
    attach,
    detach,
    receive
  };
}

// A messaging transport over a socket's text frames, both ways
export function createFrameTransport({
  send,
  onFrame
}: {
  send: (json: string) => void;
  onFrame: (listener: (text: string) => void) => void;
}) {
  const transport: Transport = {
    post(envelope) {
      send(JSON.stringify(envelope));
    },
    listen(receive) {
      onFrame(json =>
        deliver({
          json,
          receive
        })
      );
    }
  };
  return transport;
}
