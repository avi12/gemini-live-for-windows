import { failureWords } from "@/anonymous/failure-words.ts";
import { isPausedForRobotCheck } from "@/anonymous/robot-check-pause.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext, PillState } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { engineToRun, FlowEventKind } from "@/pill/flow/flow.ts";
import { showOn } from "@/pill/menus/displays.ts";
import { connect, followEngine } from "@/pill/session/engine-events.ts";
import { isKeyboardTaken, moveSession, stopSession } from "@/pill/session/session-state.ts";
import { isBehind, isLive, SessionEventKind, SessionKind, startingOf } from "@/pill/session/state/session.ts";

// The pill's exit animation runs 260 ms in the window (pill/src/ui/motion/motion.ts), then it hides
const EXIT_SETTLE_MS = 400;

// What the flow asks the conversation to run on right now
function engineAsked({ state, deps }: PillContext) {
  return engineToRun({
    card: state.card,
    engine: deps.settings.engine
  });
}

// Makes the conversation, ready to connect; undefined when something is missing
function createConversation({ context, monitor }: { context: PillContext; monitor: Monitor }) {
  const { deps } = context;
  const kind = engineAsked(context);
  const isMissingKey = kind === EngineKind.API_KEY && !deps.settings.hasApiKey;
  if (isMissingKey) {
    stopSession({
      context,
      ranOn: kind,
      status: LiveStatus.NEEDS_SETUP
    });
    dispatch({
      context,
      event: {
        kind: FlowEventKind.KEY_MISSING
      }
    });
    return undefined;
  }

  // Google's robot check lasts hours: no request until it is over, and the other ways are offered at once
  const isPaused = kind === EngineKind.ANONYMOUS && isPausedForRobotCheck();
  if (isPaused) {
    const reason = failureWords({
      reason: AnonymousFailure.ROBOT_CHECK,
      kind
    });
    stopSession({
      context,
      ranOn: kind,
      status: LiveStatus.NEEDS_SETUP,
      detail: reason ?? ""
    });
    return undefined;
  }

  const engine = deps.engines.create({
    kind,
    monitor
  });
  moveSession({
    context,
    event: {
      kind: SessionEventKind.MADE,
      engine
    }
  });
  followEngine({
    context,
    engine
  });
  return engine;
}

// Settles once the last conversation is gone and the engine chosen last is saved. Either may be replaced
// while the other is waited for, so it goes on until both are the ones it has just waited for.
async function untilClear(state: PillState) {
  let isClear = false;
  while (!isClear) {
    const { conversationGone, engineSaved } = state;
    await conversationGone;
    await engineSaved;
    isClear = state.conversationGone === conversationGone && state.engineSaved === engineSaved;
  }
}

// Puts the pill up for the conversation that is starting, and makes it as soon as nothing is in its way.
// Undefined when there is none to connect.
async function makeConversation(context: PillContext) {
  const { state, deps, captions } = context;
  const asked = startingOf(state.session);
  if (!asked) {
    return undefined;
  }

  captions.clear();
  showOn({
    context,
    monitor: asked.monitor
  });
  await untilClear(state);

  // Put away meanwhile, and perhaps brought up again, which is a start of its own
  const starting = startingOf(state.session);
  const isOver = starting === undefined || starting.start !== asked.start;
  if (isOver) {
    return undefined;
  }

  // Looked up only now: another may have been picked while it waited, or this one unplugged
  const monitor = deps.displays.reconcile({
    all: deps.displays.all(),
    display: starting.monitor
  });
  return context.inOneTurn(() =>
    createConversation({
      context,
      monitor
    })
  );
}

// Whatever breaks on the way to a conversation, the pill says why: it is never left starting, with nothing
// on its way
async function tryConversation(context: PillContext) {
  try {
    return await makeConversation(context);
  } catch (error) {
    const detail = errorMessage(error);
    context.deps.log(`making the conversation failed: ${detail}`);
    stopSession({
      context,
      ranOn: engineAsked(context),
      status: LiveStatus.STOPPED,
      detail
    });
    return undefined;
  }
}

// The one way from starting to running, whatever it was started by
async function makeAndConnect(context: PillContext) {
  const engine = await tryConversation(context);
  if (!engine) {
    return;
  }

  await connect({
    context,
    engine
  });
}

export async function startConversation({ context, monitor }: { context: PillContext; monitor: Monitor }) {
  const { state, deps } = context;
  // One runs, or is on its way
  if (isLive(state.session)) {
    return;
  }

  const isComingUp = state.session.kind === SessionKind.AWAY;
  if (isComingUp) {
    runInBackground({
      context,
      task: deps.previousApp.settle({ isWanted: () => !isKeyboardTaken(state) }),
      name: "settling the previous app"
    });
  }

  await context.inOneTurn(() => {
    moveSession({
      context,
      event: {
        kind: SessionEventKind.BRING_UP,
        monitor
      }
    });
    dispatch({
      context,
      event: {
        kind: FlowEventKind.START
      }
    });
    return makeAndConnect(context);
  });
}

// Once the pill's exit has finished and its window is gone, hands focus back. That belongs to this time it
// was put away: up again by then, it asks for the focus it needs itself.
async function restoreFocus({ state, deps }: PillContext) {
  const { session: putAway } = state;
  await deps.delay(EXIT_SETTLE_MS);

  const isOver = state.session !== putAway;
  if (isOver) {
    return;
  }

  deps.previousApp.restore();
}

export async function endConversation(context: PillContext) {
  context.inOneTurn(() => {
    moveSession({
      context,
      event: {
        kind: SessionEventKind.PUT_AWAY
      }
    });
    dispatch({
      context,
      event: {
        kind: FlowEventKind.END
      }
    });
  });
  runInBackground({
    context,
    task: restoreFocus(context),
    name: "restoring focus"
  });

  await context.state.conversationGone;
}

// Lets the last conversation go, then starts the one asked for by then
async function startAgain(context: PillContext) {
  const { state, deps } = context;
  moveSession({
    context,
    event: {
      kind: SessionEventKind.REPLACE,
      monitor: state.conversation?.monitor ?? state.pillMonitor ?? deps.displays.active()
    }
  });
  await makeAndConnect(context);
}

// Keeps the conversation the one the flow asks for. Runs on every change of the state, so no event has to
// start or stop a conversation itself. While one is being started nothing is behind, so two never start at
// once, and the one started is what the flow asks for by then.
export function followFlow(context: PillContext) {
  const isLeftAlone = !isBehind({
    session: context.state.session,
    engine: engineAsked(context)
  });
  if (isLeftAlone) {
    return;
  }

  runInBackground({
    context,
    task: startAgain(context),
    name: "starting the conversation again"
  });
}
