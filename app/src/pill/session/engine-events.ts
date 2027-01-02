import { BREATHING_GLOW } from "@gemini-live/protocol/view";

import { failureOf, failureWords } from "@/anonymous/failure-words.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { LiveEngine, LiveEvent } from "@/contracts/live-engine.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { isCurrent } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { FlowEventKind } from "@/pill/flow/flow.ts";
import { followGlow } from "@/pill/glow/glow-state.ts";
import { refreshAudioDevices } from "@/pill/menus/audio-devices.ts";
import { askToSignIn } from "@/pill/menus/connect/setup-panels.ts";
import { moveSession, stopSession } from "@/pill/session/session-state.ts";
import type { SessionEvent } from "@/pill/session/state/session.ts";
import { isListening, SessionEventKind } from "@/pill/session/state/session.ts";

const API_KEY_ERROR = /API key/i;
// About 12 views a second for a moving level: the glow eases between them on its own
const LEVEL_PUSH_MILLISECONDS = 80;
// When a view last went out for a level
const levelPush = { at: 0 };

// The conversation died: keep the pill up with the reason, so the failure shows
function fail({ context, engine, reason: rawReason }: { context: PillContext; engine: LiveEngine; reason: string }) {
  // The log keeps the raw reason; the pill says it in words
  context.deps.log(`ended: ${rawReason}`);
  const failure = failureOf(rawReason);
  const reason =
    failureWords({
      reason: rawReason,
      kind: engine.kind
    }) ?? rawReason;
  const isSignInEnded = failure === AnonymousFailure.SIGN_IN_REQUIRED && engine.kind === EngineKind.GOOGLE;
  context.inOneTurn(() => {
    stopSession({
      context,
      ranOn: engine.kind,
      status: isSignInEnded ? LiveStatus.NEEDS_SIGN_IN : LiveStatus.STOPPED,
      detail: reason
    });

    if (isSignInEnded) {
      askToSignIn(context);
    }

    context.captions.addNote(reason);
  });
}

// The engine says how it goes. Once it listens, nothing is missing any more.
function say({ context, event }: { context: PillContext; event: SessionEvent }) {
  context.inOneTurn(() => {
    moveSession({
      context,
      event
    });

    if (isListening(context.state.session)) {
      dispatch({
        context,
        event: {
          kind: FlowEventKind.LISTENING
        }
      });
    }
  });
}

function onEngineEvent({ context, engine, event }: { context: PillContext; engine: LiveEngine; event: LiveEvent }) {
  const { state, captions } = context;
  const isReplaced = !isCurrent({
    context,
    engine
  });
  if (isReplaced) {
    return;
  }

  switch (event.kind) {
    case LiveEventKind.STATUS:
      say({
        context,
        event: {
          kind: SessionEventKind.SAID,
          status: event.status
        }
      });
      break;
    case LiveEventKind.TRANSCRIPT:
      captions.show(event);
      break;
    case LiveEventKind.LINKS:
      captions.showLinks(event.links);
      break;
    case LiveEventKind.LEVEL:
      {
        const next = followGlow({
          glow: state.glow,
          rms: event.rms,
          isUser: event.isUser
        });
        // Levels arrive about 30 times a second; a repeat of the same glow rebuilds and sends nothing
        const isSameGlow =
          next.mode === state.glow.mode && next.isUser === state.glow.isUser && next.level === state.glow.level;
        // A change of level alone is sent at most every LEVEL_PUSH_MILLISECONDS: a view at every level
        // kept the pill's thread so busy that a press (Confirm on the voice card) waited seconds
        const isLevelOnly = !isSameGlow && next.mode === state.glow.mode && next.isUser === state.glow.isUser;
        state.glow = next;
        const now = performance.now();
        const isTooSoon = isLevelOnly && next.level > 0 && now - levelPush.at < LEVEL_PUSH_MILLISECONDS;
        const isPushed = !isSameGlow && !isTooSoon;
        if (isPushed) {
          levelPush.at = now;
          context.changed();
        }
      }
      break;
    case LiveEventKind.ENDED:
      fail({
        context,
        engine,
        reason: event.reason
      });
      break;
  }
}

// Shows what the engine reports for as long as it is the conversation
export function followEngine({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  engine.onEvent(event =>
    onEngineEvent({
      context,
      engine,
      event
    })
  );
}

// Why the engine would not start; undefined once it has
async function problemWithStart(engine: LiveEngine) {
  try {
    await engine.start();
    return undefined;
  } catch (error) {
    return errorMessage(error);
  }
}

// Shows why the start failed; a missing or refused API key brings up the key prompt
function failToStart({ context, engine, problem }: { context: PillContext; engine: LiveEngine; problem: string }) {
  context.deps.log(`start failed: ${problem}`);
  context.inOneTurn(() => {
    fail({
      context,
      engine,
      reason: problem
    });

    if (API_KEY_ERROR.test(problem)) {
      dispatch({
        context,
        event: {
          kind: FlowEventKind.KEY_MISSING
        }
      });
    }
  });
}

// Starts the engine, for as long as it is the conversation
export async function connect({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  const problem = await problemWithStart(engine);
  // Ended, or replaced, while connecting
  const isReplaced = !isCurrent({
    context,
    engine
  });
  if (isReplaced) {
    return;
  }

  if (problem !== undefined) {
    failToStart({
      context,
      engine,
      problem
    });
    return;
  }

  context.inOneTurn(() => {
    say({
      context,
      event: {
        kind: SessionEventKind.CONNECTED
      }
    });

    if (!engine.reportsLevels) {
      context.state.glow = BREATHING_GLOW;
      context.changed();
    }

    refreshAudioDevices(context);
  });
}
