// Typed messaging in @webext-core/messaging's style, over channels that library doesn't cover: the
// WebView2 bridge between the app and its hidden pages, and the WebSocket between the app and the
// browser extension. Each channel declares a protocol map keyed by an enum,
//
//   enum GlicMessage { Capture = 'capture' }
//   interface GlicProtocolMap { [GlicMessage.CAPTURE](): Frame | null }
//
// and both ends call sendMessage(type, data) / onMessage(type, handler) as with the library. The
// signatures use the library's own public types.

import { z } from "@gemini-live/protocol/zod";
import { createGuard, isError } from "@gemini-live/protocol/zod-guard";
import type { GetDataType, GetReturnType, MaybePromise, Message, RemoveListenerCallback } from "@webext-core/messaging";

/**
 * Any protocol map: message type -> `(data) => return` declaration, as in the library. `object`
 * rather than a record: an interface of method signatures has no index signature, so it is not
 * assignable to `Record<string, unknown>`, but every object type still meets the library's own
 * `Record<string, any>` constraint.
 */
export type ProtocolMap = object;

/** The library's GenericMessenger, minus its per-transport send arguments. */
export interface Messenger<TProtocolMap extends ProtocolMap> {
  sendMessage<TType extends keyof TProtocolMap>(
    type: TType,
    ...args: GetDataType<TProtocolMap[TType]> extends undefined ? [data?: undefined] : never
  ): Promise<GetReturnType<TProtocolMap[TType]>>;
  sendMessage<TType extends keyof TProtocolMap>(
    type: TType,
    data: GetDataType<TProtocolMap[TType]>
  ): Promise<GetReturnType<TProtocolMap[TType]>>;
  onMessage<TType extends keyof TProtocolMap>(
    type: TType,
    onReceived: (message: Message<TProtocolMap, TType>) => void | MaybePromise<GetReturnType<TProtocolMap[TType]>>
  ): RemoveListenerCallback;
  removeAllListeners(): void;
}

/** How envelopes cross one channel. */
export interface Transport {
  /** Sends one envelope; a plain JSON-safe object. */
  post(envelope: object): void;
  /** Delivers every envelope that arrives, unparsed and unchecked. */
  listen(receive: (envelope: unknown) => void): void;
}

interface MessagingConfig {
  /**
   * How long sendMessage waits for the other end before rejecting. Our channels drop messages
   * while a page navigates or a socket reconnects, so nothing waits forever.
   */
  timeoutMs: number;
}

// The two envelopes: a request, and the reply to one
const isRequest = createGuard(
  z.looseObject({
    id: z.number(),
    type: z.string(),
    data: z.unknown().optional(),
    timestamp: z.number()
  })
);

const isReply = createGuard(
  z.looseObject({
    replyTo: z.number(),
    res: z.unknown().optional(),
    err: z.string().nullish()
  })
);

type GuardedBy<TGuard> = TGuard extends ((value: unknown) => value is infer TValue) ? TValue : never;
type Request = GuardedBy<typeof isRequest>;
type Reply = GuardedBy<typeof isReply>;

/** Messages to and from the other end of `transport`, typed by `TProtocolMap`. */
export function defineMessaging<TProtocolMap extends ProtocolMap>(transport: Transport, config: MessagingConfig) {
  const handlers = new Map<string, (request: Request) => unknown>();
  const pending = new Map<
    number,
    {
      resolve(res: unknown): void;
      reject(error: Error): void;
    }
  >();
  let nextId = 1;

  // The request is `type`'s message. Its data is the sender's word, unchecked, as in the library.
  function isMessageOf<TType extends keyof TProtocolMap>(
    request: Request,
    type: TType
  ): request is Request & Message<TProtocolMap, TType> {
    return request.type === String(type);
  }

  async function answer(request: Request) {
    const handler = handlers.get(request.type);
    if (!handler) {
      transport.post({
        replyTo: request.id,
        err: `No listener for "${request.type}"`
      });
      return;
    }

    try {
      const res = await handler(request);
      transport.post({
        replyTo: request.id,
        res: res ?? null
      });
    } catch (error) {
      transport.post({
        replyTo: request.id,
        err: isError(error) ? error.message : String(error)
      });
    }
  }

  function settle(reply: Reply) {
    const waiting = pending.get(reply.replyTo);
    if (!waiting) {
      return; // timed out already, or not ours
    }

    pending.delete(reply.replyTo);

    if (reply.err != null) {
      waiting.reject(new Error(reply.err));
      return;
    }

    waiting.resolve(reply.res);
  }

  transport.listen(envelope => {
    if (isRequest(envelope)) {
      void answer(envelope);
      return;
    }

    if (isReply(envelope)) {
      settle(envelope);
    }
  });

  function sendMessage<TType extends keyof TProtocolMap>(
    type: TType,
    ...args: GetDataType<TProtocolMap[TType]> extends undefined ? [data?: undefined] : never
  ): Promise<GetReturnType<TProtocolMap[TType]>>;
  function sendMessage<TType extends keyof TProtocolMap>(
    type: TType,
    data: GetDataType<TProtocolMap[TType]>
  ): Promise<GetReturnType<TProtocolMap[TType]>>;
  function sendMessage<TType extends keyof TProtocolMap>(type: TType, data?: unknown) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      // The reply's value is the other end's word, unchecked, as in the library.
      const timer = setTimeout(() => {
        if (pending.delete(id)) {
          reject(new Error(`No reply to "${String(type)}" in ${config.timeoutMs} ms`));
        }
      }, config.timeoutMs);
      // An answered request drops its timer, which would otherwise hold memory (and a process) open
      pending.set(id, {
        resolve(res) {
          clearTimeout(timer);
          resolve(res);
        },
        reject(error) {
          clearTimeout(timer);
          reject(error);
        }
      });
      transport.post({
        id,
        type,
        data: data ?? null,
        timestamp: Date.now()
      });
    });
  }

  return {
    sendMessage,
    onMessage(type, onReceived) {
      const key = String(type);
      if (handlers.has(key)) {
        throw new Error(`"${key}" already has a listener`);
      }

      handlers.set(key, request => {
        if (!isMessageOf(request, type)) {
          throw new Error(`"${request.type}" reached the listener for "${key}"`);
        }

        return onReceived(request);
      });
      return () => handlers.delete(key);
    },
    removeAllListeners: () => handlers.clear()
  } satisfies Messenger<TProtocolMap>;
}
