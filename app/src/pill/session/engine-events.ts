import { BREATHING_GLOW } from "@gemini-live/protocol/view";

import { LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import type { LiveEngine, LiveEvent } from "@/contracts/live-engine.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { isCurrent, runInBackground } from "@/pill/context.ts";
import { followGlow } from "@/pill/glow/glow-state.ts";
import { askForKey, onExtensionNeeded } from "@/pill/menus/connect/setup-panels.ts";
import { refreshMicrophones } from "@/pill/menus/microphones.ts";
import { detach, setMuted, setStatus } from "@/pill/session/session-state.ts";

const API_KEY_ERROR = /API key/i;
// About 12 views a second for a moving level: the glow eases between them on its own
const LEVEL_PUSH_MILLISECONDS = 80;
// When a view last went out for a level
const levelPush = { at: 0 };

// A session died: keep the pill up with the reason, so the failure shows
function fail({ context, engine, reason }: { context: PillContext; engine: LiveEngine; reason: string }) {
  const isReplaced = !isCurrent({
    context,
    engine
  });
  if (isReplaced) {
    return;
  }

  context.deps.log(`ended: ${reason}`);
  detach(context);
  setStatus({
    context,
    status: LiveStatus.STOPPED,
    detail: reason
  });
  context.captions.addNote(reason);
  runInBackground({
    context,
    task: engine.dispose(),
    name: "disposing the ended engine"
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
      setStatus({
        context,
        status: event.status
      });
      break;
    case LiveEventKind.TRANSCRIPT:
      captions.show({
        text: event.text,
        isUser: event.isUser
      });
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

  engine.onExtensionNeeded(isNeeded => {
    const isReplaced = !isCurrent({
      context,
      engine
    });
    if (isReplaced) {
      return;
    }

    onExtensionNeeded({
      context,
      isNeeded
    });
  });
}

// Starts the engine and, once it listens, applies the mute again; a start that fails shows why, and a
// missing or refused API key brings up the key prompt
export async function connect({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  const { state, deps } = context;
  function isReplaced() {
    return !isCurrent({
      context,
      engine
    });
  }

  try {
    await engine.start();
  } catch (error) {
    if (isReplaced()) {
      return;
    }

    const message = errorMessage(error);
    deps.log(`start failed: ${message}`);
    fail({
      context,
      engine,
      reason: message
    });

    if (API_KEY_ERROR.test(message)) {
      askForKey(context);
    }

    return;
  }

  // Ended while connecting
  if (isReplaced()) {
    return;
  }

  setStatus({
    context,
    status: LiveStatus.LISTENING
  });

  if (!engine.reportsLevels) {
    state.glow = BREATHING_GLOW;
  }

  setMuted({
    context,
    isMuted: state.isMuted
  });
  refreshMicrophones(context);
}
