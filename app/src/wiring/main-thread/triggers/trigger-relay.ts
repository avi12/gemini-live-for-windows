import type { KeyTrigger } from "@/core/instance/key-trigger.ts";
import type { KeyTriggerPayload } from "@/entry/activation/protocol.ts";
import { createMachine } from "@/lib/state/machine.ts";
import { NO_PRESS_YET, PressEventKind, PressVerdict, stepPress } from "@/wiring/main-thread/triggers/press-state.ts";
import type { PressEvent, PressState } from "@/wiring/main-thread/triggers/press-state.ts";

// Hands key triggers to the pill controller once it exists. A press that arrives while the app is
// still starting (the pipe is served before the controller is built) waits instead of being lost.
export function createTriggerRelay({
  now = () => performance.now(),
  log = () => undefined
}: {
  now?: () => number;
  log?: (message: string) => void;
} = {}) {
  let target: ((trigger: KeyTrigger) => void) | undefined;
  const waiting: KeyTrigger[] = [];

  function handOver(trigger: KeyTrigger) {
    if (target) {
      target(trigger);
      return;
    }

    waiting.push(trigger);
  }

  const presses = createMachine<PressState, PressEvent>({
    initial: NO_PRESS_YET,
    step: stepPress,
    stayOf: ({ phase }) => phase,
    follow({ state, event }) {
      const isOther = event.kind !== PressEventKind.PRESSED;
      if (isOther) {
        return;
      }

      const { trigger, source } = event.press;
      log(`key: ${trigger} from ${source}`);
      const isDropped = state.verdict !== PressVerdict.COUNTED;
      if (isDropped) {
        log(`key: dropped the ${trigger}: ${state.verdict}`);
        return;
      }

      handOver(trigger);
    }
  });

  return {
    send(press: KeyTriggerPayload) {
      presses.send({
        kind: PressEventKind.PRESSED,
        press,
        at: now()
      });
    },
    attach(next: (trigger: KeyTrigger) => void) {
      target = next;
      for (const trigger of waiting.splice(0)) {
        next(trigger);
      }
    },
    /** The pill is on the screen: from here on every tap counts. */
    up() {
      presses.send({ kind: PressEventKind.PILL_UP });
    },
    /** The app is on its way out: from here on no press is followed. */
    leave() {
      presses.send({ kind: PressEventKind.LEFT });
    }
  };
}
