import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import type { PillContext } from "@/pill/context.ts";
import { endConversation, startConversation } from "@/pill/session/conversation.ts";
import { moveMic, setMuted } from "@/pill/session/session-state.ts";
import { MicEventKind } from "@/pill/session/state/mic.ts";
import { isLive } from "@/pill/session/state/session.ts";

// The Copilot key: a tap toggles, a hold starts. A mute left from the last conversation never greets the
// next one: the mic opens by itself, as soon as Gemini is ready to listen
export function handleTrigger({ context, trigger }: { context: PillContext; trigger: KeyTrigger }) {
  const { deps, state } = context;
  deps.log(`trigger ${trigger}`);
  const isUp = isLive(state.session);
  const isTap = trigger === KeyTrigger.TAP;
  const isEnding = isTap && isUp;
  if (isEnding) {
    return endConversation(context);
  }

  const isHoldStart = trigger === KeyTrigger.HOLD_START;
  const isStarting = isTap || (isHoldStart && !isUp);
  const isUnmuting = isHoldStart && isUp;
  if (isUnmuting) {
    setMuted({
      context,
      isMuted: false
    });
  }

  if (isStarting) {
    return context.inOneTurn(() => {
      moveMic({
        context,
        event: {
          kind: MicEventKind.GREET
        }
      });
      return startConversation({
        context,
        monitor: deps.displays.active()
      });
    });
  }

  return Promise.resolve();
}
