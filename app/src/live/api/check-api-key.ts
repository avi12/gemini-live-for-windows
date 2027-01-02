import { errorMessage } from "@/lib/error-message.ts";
import { SETUP_REJECTED_PREFIX } from "@/live/api/constants.ts";
import { createLiveSession } from "@/live/api/live-session.ts";
import { connectWebSocket, type SocketConnector } from "@/live/api/socket.ts";
import type { LiveConfig, LogSink } from "@/live/ports.ts";

// Why a key did not pass, for the person to act on: a refused key is theirs to replace, the others are
// about reaching Google and worth trying again
export const KeyFailure = {
  REFUSED: "refused",
  UNREACHABLE: "unreachable",
  TIMED_OUT: "timedOut"
} as const;

export type KeyFailure = (typeof KeyFailure)[keyof typeof KeyFailure];

export type KeyCheck =
  | { readonly isUsable: true }
  | {
      readonly isUsable: false;
      readonly failure: KeyFailure;
      // What the server or the network said, for the log; it never holds the key
      readonly detail: string;
    };

// A setup the server never answers must not leave the person waiting on a spinner
const CHECK_TIMEOUT_MS = 10_000;
// The longest a server's reason is kept for the log
const DETAIL_LIMIT = 200;

// The conversation's events mean nothing to a check, which only waits for setup to be accepted
function ignore() {
  return undefined;
}

const USABLE = { isUsable: true } as const satisfies KeyCheck;

function failedCheck({ failure, detail }: { failure: KeyFailure; detail: string }) {
  return {
    isUsable: false,
    failure,
    detail: detail.slice(0, DETAIL_LIMIT)
  } as const satisfies KeyCheck;
}

async function attemptSetup(session: ReturnType<typeof createLiveSession>) {
  try {
    await session.open();
    return USABLE;
  } catch (error) {
    const detail = errorMessage(error);
    const isRefused = detail.startsWith(SETUP_REJECTED_PREFIX);
    return failedCheck({
      failure: isRefused ? KeyFailure.REFUSED : KeyFailure.UNREACHABLE,
      detail
    });
  }
}

// A promise that answers "timed out" after a while, and the way to call it off
function giveUpAfter(milliseconds: number) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const answer = new Promise<ReturnType<typeof failedCheck>>(resolve => {
    timer = setTimeout(
      () =>
        resolve(
          failedCheck({
            failure: KeyFailure.TIMED_OUT,
            detail: "no answer to the setup"
          })
        ),
      milliseconds
    );
  });
  return {
    answer,
    cancel: () => clearTimeout(timer)
  };
}

// Whether a key is good for Gemini Live: the Live API is asked to set up a conversation with it, the
// same first step every conversation takes, and the key counts only when the server accepts. A key
// that is wrong, refused for Live, or out of quota fails here instead of on the first spoken word.
export async function checkApiKey({
  key,
  model,
  voice,
  log,
  connect = connectWebSocket,
  timeoutMilliseconds = CHECK_TIMEOUT_MS
}: {
  key: string;
  model: LiveConfig["model"];
  voice: LiveConfig["voice"];
  log: LogSink;
  connect?: SocketConnector;
  timeoutMilliseconds?: number;
}) {
  const session = createLiveSession({
    config: {
      apiKey: () => key,
      model,
      voice
    },
    connect,
    log,
    listeners: {
      onAudio: ignore,
      onInterrupted: ignore,
      onUserText: ignore,
      onModelText: ignore,
      onAnswerOver: ignore,
      onStatus: ignore,
      onClosed: ignore
    }
  });
  const timeout = giveUpAfter(timeoutMilliseconds);

  try {
    return await Promise.race([attemptSetup(session), timeout.answer]);
  } finally {
    timeout.cancel();
    await session.dispose();
  }
}
