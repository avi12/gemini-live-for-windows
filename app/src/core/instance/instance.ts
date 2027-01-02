import net from "node:net";

import { defineMessaging } from "@gemini-live/messaging";
import { z } from "@gemini-live/protocol/zod";
import { createGuard } from "@gemini-live/protocol/zod-guard";

import { noop } from "@/lib/noop.ts";
import { socketTransport } from "@/lib/transport/socket-transport.ts";

import { ActivationMessage } from "./activation-protocol.ts";
import type { ActivationProtocolMap } from "./activation-protocol.ts";
import { KeyTrigger, keyTriggerSchema } from "./key-trigger.ts";

const ACTIVATE_PIPE = String.raw`\\.\pipe\GeminiLive.Activate`;
const CONNECT_TIMEOUT_MS = 150;
// A copy waits this long for the app to say that it has the press. The app may be busy for seconds and
// answer after all; one that dies meanwhile closes the pipe, and the copy takes its place with the press.
const REPLY_TIMEOUT_MS = 10_000;
// Of two copies left waiting by an app that ended, one claims the pipe and the other hands its press to it
const CLAIM_ATTEMPTS = 3;

const isAddressInUse = createGuard(z.looseObject({ code: z.literal("EADDRINUSE") }));

function messagingOver(socket: net.Socket) {
  return defineMessaging<ActivationProtocolMap>(socketTransport(socket), { timeoutMs: REPLY_TIMEOUT_MS });
}

// Connects to whoever serves the pipe; undefined when nobody answers in time
function connectToInstance(pipePath: string) {
  return new Promise<net.Socket | undefined>(resolve => {
    const socket = net.connect(pipePath);
    const timer = setTimeout(() => {
      socket.destroy();
      resolve(undefined);
    }, CONNECT_TIMEOUT_MS);
    socket.once("error", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
    socket.once("connect", () => {
      clearTimeout(timer);
      resolve(socket);
    });
  });
}

/**
 * Sends one message to whoever serves the pipe.
 *
 * @returns Whether an app has it. What is in the pipe is heard however late, so an app too busy to answer
 * in time has it too, and must not be told again. Only an app that is gone before it answered has not.
 */
async function tellInstance({
  pipePath,
  tell
}: {
  pipePath: string;
  tell: (messaging: ReturnType<typeof messagingOver>) => Promise<unknown>;
}) {
  const socket = await connectToInstance(pipePath);
  if (!socket) {
    return false;
  }

  const isGone = new Promise<boolean>(resolve => {
    socket.once("close", () => resolve(false));
  });
  const isHeard = tell(messagingOver(socket))
    .catch(noop)
    .then(() => true);
  const isTaken = await Promise.race([isHeard, isGone]);
  socket.destroy();
  return isTaken;
}

// Whether the app is running, asked without starting anything
export function isInstanceRunning({ pipePath = ACTIVATE_PIPE }: { pipePath?: string } = {}) {
  return tellInstance({
    pipePath,
    tell: messaging => messaging.sendMessage(ActivationMessage.PING)
  });
}

/**
 * Hands a start over to the running app.
 *
 * @param options - `trigger` is the press the start was made for. Null is a start nobody asked for (at
 * sign-in, after a crash): the app is only asked whether it is there, and hears of no press.
 * @returns Whether there is an app, which has the press now; false when this copy is to be it.
 */
export function forwardTrigger({
  pipePath = ACTIVATE_PIPE,
  trigger
}: {
  pipePath?: string;
  trigger: KeyTrigger | null;
}) {
  const isUnasked = trigger === null;
  if (isUnasked) {
    return isInstanceRunning({ pipePath });
  }

  return tellInstance({
    pipePath,
    tell: messaging => messaging.sendMessage(ActivationMessage.TRIGGER, trigger)
  });
}

function listen({ server, pipePath }: { server: net.Server; pipePath: string }) {
  return new Promise<boolean>((resolve, reject) => {
    server.once("error", error => {
      if (isAddressInUse(error)) {
        resolve(false);
        return;
      }

      reject(error);
    });
    server.listen(pipePath, () => resolve(true));
  });
}

function serve({ pipePath, onTrigger }: { pipePath: string; onTrigger: (trigger: KeyTrigger) => void }) {
  const sockets = new Set<net.Socket>();
  let isLeaving = false;

  function leave() {
    isLeaving = true;
  }

  const server = net.createServer(socket => {
    sockets.add(socket);
    socket.once("close", () => sockets.delete(socket));
    const messaging = messagingOver(socket);
    messaging.onMessage(ActivationMessage.PING, noop);
    messaging.onMessage(ActivationMessage.TRIGGER, message => {
      const trigger = keyTriggerSchema.parse(message.data);
      if (isLeaving) {
        return new Promise<void>(noop);
      }

      onTrigger(trigger);
      return undefined;
    });
  });
  return {
    server,
    isListening: listen({
      server,
      pipePath
    }),
    leave,
    close: () =>
      new Promise<void>(resolve => {
        server.close(() => resolve());
        // The server is closed once nobody is connected, and a copy left without an answer stays
        for (const socket of sockets) {
          socket.destroy();
        }
      })
  };
}

// The pipe is the lock: the first process to serve it is the app. A later launch hands its start
// (`forwardTrigger`) to that one and is told to exit. One that ends before it has answered leaves the
// start to the copy, which then claims the pipe itself.
export async function claimInstance({
  trigger = KeyTrigger.TAP,
  onTrigger,
  pipePath = ACTIVATE_PIPE,
  attempts = CLAIM_ATTEMPTS
}: {
  trigger?: KeyTrigger | null;
  onTrigger: (trigger: KeyTrigger) => void;
  pipePath?: string;
  attempts?: number;
}) {
  const { server, isListening, leave, close } = serve({
    pipePath,
    onTrigger
  });
  if (await isListening) {
    server.on("error", noop);
    return {
      isPrimary: true as const,
      /** The app is on its way out: a press is no longer answered, so the copy it started takes over. */
      leave,
      close
    };
  }

  const isForwarded = await forwardTrigger({
    pipePath,
    trigger
  });
  const isLeftToThisCopy = !isForwarded && attempts > 1;
  if (isLeftToThisCopy) {
    return claimInstance({
      trigger,
      onTrigger,
      pipePath,
      attempts: attempts - 1
    });
  }

  return {
    isPrimary: false as const,
    isForwarded
  };
}
