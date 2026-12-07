// Asks the app's native messaging host where this run of the app listens.
import { defineMessaging, type Transport } from "@gemini-live/messaging";
import { linkInfoSchema, NATIVE_HOST_NAME, NativeMessage, type NativeProtocolMap } from "@gemini-live/protocol/link";

// The browser starts the host process per ask; give it time to boot before calling the link gone.
const NATIVE_TIMEOUT_MS = 10000;

/** A native host port as a messaging transport: the browser frames JSON both ways. */
function portTransport(port: Browser.runtime.Port) {
  return {
    post(envelope) {
      // A port the host already closed throws; its sender's timeout (or the disconnect) reports it.
      try {
        port.postMessage(envelope);
      } catch {
        // Gone already.
      }
    },
    listen(receive) {
      port.onMessage.addListener((message: unknown) => receive(message));
    }
  } satisfies Transport;
}

/**
 * The running app's link, asked of its native messaging host; undefined when the host isn't
 * installed or the app isn't running, so the caller retries later.
 */
export async function readLinkInfo() {
  let port: Browser.runtime.Port;
  try {
    port = browser.runtime.connectNative(NATIVE_HOST_NAME);
  } catch {
    return undefined;
  }

  const disconnected = new Promise<undefined>(resolve => {
    port.onDisconnect.addListener(() => {
      // Reading lastError marks it handled: a missing or crashed host just means "no link yet".
      void browser.runtime.lastError;
      resolve(undefined);
    });
  });
  const messenger = defineMessaging<NativeProtocolMap>(portTransport(port), { timeoutMs: NATIVE_TIMEOUT_MS });
  try {
    const reply = await Promise.race([messenger.sendMessage(NativeMessage.LINK), disconnected]);
    const info = linkInfoSchema.safeParse(reply);
    return info.success ? info.data : undefined;
  } catch {
    return undefined;
  } finally {
    messenger.removeAllListeners();
    port.disconnect();
  }
}
