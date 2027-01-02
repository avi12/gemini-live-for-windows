import { ConnectionPhase } from "@/anonymous/session/connection/connection-phase.ts";
import { createUplink, type UplinkInput } from "@/anonymous/session/connection/uplink-queue.ts";
import { AnonymousError, AnonymousFailure, StatusCode } from "@/anonymous/session/constants.ts";
import { type DownlinkEvent, DownlinkKind, eventsOfPayload } from "@/anonymous/session/downlink-events.ts";
import type { HttpFetch } from "@/anonymous/session/http.ts";
import type { TokenProvider } from "@/anonymous/session/tokens.ts";
import { buildSetup } from "@/anonymous/session/uplink-messages.ts";
import { createWebChannel, type WebChannel } from "@/anonymous/session/web-channel.ts";
import { toError } from "@/lib/error-message.ts";
import type { LogSink } from "@/live/ports.ts";

interface LiveConnectionDeps {
  readonly fetch: HttpFetch;
  readonly tokens: TokenProvider;
  readonly accountHeaders?: (() => readonly string[]) | undefined;
  // The conversation this connection goes on with
  readonly conversationId?: string | undefined;
  readonly now: () => number;
  readonly timeZone: () => string;
  readonly setupTimeoutMs: number;
  readonly log: LogSink;
  readonly onEvent: (event: DownlinkEvent) => void;
  // Once, when a connection that had opened is over for a reason other than `stop`
  readonly onLost: (failure: AnonymousError) => void;
}

/** What a session that was disposed, or never opened, answers with. */
export function closedError() {
  return new AnonymousError(AnonymousFailure.SESSION_CLOSED, "session disposed");
}

/** Any error as the failure the session reports. */
export function failureOfError(error: unknown) {
  return error instanceof AnonymousError
    ? error
    : new AnonymousError(AnonymousFailure.UNREACHABLE, toError(error).message);
}

/**
 * One connection to Live, from its setup to its end. What is sent before the server has answered the
 * setup waits for it. Once over, it says nothing more.
 */
export function createLiveConnection(deps: LiveConnectionDeps) {
  const { log } = deps;
  const started = Promise.withResolvers<void>();
  // Nobody may be waiting yet when it fails
  started.promise.catch(() => undefined);
  let phase: ConnectionPhase = ConnectionPhase.OPENING;
  let channel: WebChannel | undefined;
  const uplink = createUplink({
    now: deps.now,
    log,
    phase: () => phase,
    async post(messages) {
      await channel?.send(messages);
    },
    onFailure: error => fail(failureOfError(error))
  });

  function close() {
    phase = ConnectionPhase.OVER;
    channel?.stop();
  }

  function fail(failure: AnonymousError) {
    const last = phase;
    close();

    if (last === ConnectionPhase.LIVE) {
      deps.onLost(failure);
    }

    if (last === ConnectionPhase.OPENING) {
      started.reject(failure);
    }
  }

  function onEvent(event: DownlinkEvent) {
    if (event.kind === DownlinkKind.STATUS) {
      log(`anonymous status ${event.code} ${event.text}`);

      if (event.code === StatusCode.INTERNAL_ERROR) {
        fail(new AnonymousError(AnonymousFailure.SESSION_ERROR, `${event.code} ${event.text}`));
      }

      return;
    }

    phase = ConnectionPhase.LIVE;
    started.resolve();

    if (event.kind === DownlinkKind.CLOSE) {
      fail(new AnonymousError(AnonymousFailure.SESSION_CLOSED, "server closed the session"));
      return;
    }

    deps.onEvent(event);
  }

  function onArrays(arrays: readonly { payload: unknown }[]) {
    for (const event of arrays.flatMap(({ payload }) => eventsOfPayload(payload))) {
      if (phase === ConnectionPhase.OVER) {
        return;
      }

      onEvent(event);
    }
  }

  function throwIfOver() {
    if (phase === ConnectionPhase.OVER) {
      throw closedError();
    }
  }

  return {
    async open() {
      const tokens = await deps.tokens.get();
      throwIfOver();
      const fresh = createWebChannel({
        fetch: deps.fetch,
        tokens,
        accountHeaders: deps.accountHeaders
      });
      channel = fresh;
      await fresh.open(
        buildSetup({
          atMs: deps.now(),
          timeZone: deps.timeZone(),
          conversationId: deps.conversationId
        })
      );
      throwIfOver();
      fresh.listen({
        onArrays,
        onEnd(error) {
          if (error) {
            fail(error);
          }
        }
      });
      const timer = setTimeout(
        () => fail(new AnonymousError(AnonymousFailure.SETUP_REJECTED, "no answer to setup")),
        deps.setupTimeoutMs
      );
      try {
        await started.promise;
      } finally {
        clearTimeout(timer);
      }
      uplink.start();
      return tokens;
    },
    /** Ends it, and gives back what was said and shown that it did not send: the connection after it may. */
    stop() {
      close();
      started.reject(closedError());
      return uplink.giveUp();
    },
    takeOver: (unsent: readonly UplinkInput[]) => uplink.takeOver(unsent),
    sendAudio: (pcm16: Uint8Array) => uplink.sendAudio(pcm16),
    sendFrame: (jpeg: Uint8Array) => uplink.sendFrame(jpeg),
    sendReport: (report: readonly unknown[]) => uplink.sendReport(report)
  };
}

export type LiveConnection = ReturnType<typeof createLiveConnection>;
