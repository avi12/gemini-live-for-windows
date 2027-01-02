import { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { KeySource } from "@/entry/activation/protocol.ts";
import type { KeyTriggerPayload } from "@/entry/activation/protocol.ts";

// What a press of the key is counted as, all of it in one place: one press is one, however often the
// shell tells of it, and so are all those made before the pill can be seen. `stepPress` decides;
// trigger-relay.ts follows it.

// After the fast path hears a press, the shell still launches the protocol URI a few seconds later
// (measured: about 3.5 s), and that second copy forwards the same press. It would toggle the pill
// straight back, so a forwarded press inside this window of a fast-path one is that echo.
export const FORWARDED_ECHO_MILLISECONDS = 8000;

// The shell also repeats a fast-path tap itself, measured 3.3 to 3.5 s after the press. Only that
// band is treated as the repeat, so a quick second press by the user still counts.
export const REPEAT_ECHO_FROM_MILLISECONDS = 2800;
export const REPEAT_ECHO_UNTIL_MILLISECONDS = 4200;

/** How far the start has come, as a press of the key sees it. */
export const StartPhase = {
  // Nobody has asked for the pill yet
  STARTING: "starting",
  // Somebody has, and it is on its way. A start takes seconds, up to half a minute from the dev run
  ASKED: "asked",
  // The pill can be seen, so a tap shows or hides it
  UP: "up",
  // The app is on its way out and only saves what it has to
  LEAVING: "leaving"
} as const;
export type StartPhase = (typeof StartPhase)[keyof typeof StartPhase];

export const PressVerdict = {
  COUNTED: "counted",
  // The shell tells of an earlier press again
  ECHO: "echo",
  // Nothing is on the screen yet, so somebody who taps again is still asking for the pill; counted, the
  // second tap would hide it before it was ever seen
  ASKED_AGAIN: "asked again",
  // The copy of the app this press started takes over with it (core/instance/instance.ts)
  LEFT_TO_COPY: "left to the next copy"
} as const;
export type PressVerdict = (typeof PressVerdict)[keyof typeof PressVerdict];

// A press the fast path heard, which the shell is yet to tell of again
interface FastPress {
  trigger: KeyTrigger;
  at: number;
  // The shell repeats each press once: from then on the same press is the person's own
  isRepeated: boolean;
}

export interface PressState {
  phase: StartPhase;
  // Oldest first
  fastPresses: readonly FastPress[];
  // What the last press was counted as; undefined before the first
  verdict: PressVerdict | undefined;
}

export const NO_PRESS_YET: PressState = {
  phase: StartPhase.STARTING,
  fastPresses: [],
  verdict: undefined
};

export const PressEventKind = {
  PRESSED: "pressed",
  // The pill is on the screen
  PILL_UP: "pill up",
  // The app begins to end
  LEFT: "left"
} as const;

interface Pressed {
  press: KeyTriggerPayload;
  at: number;
}

export type PressEvent =
  | (Pressed & { kind: typeof PressEventKind.PRESSED })
  | { kind: typeof PressEventKind.PILL_UP }
  | { kind: typeof PressEventKind.LEFT };

// The earlier press that this one only tells of again. A hold tells of no tap, nor a tap of a hold
function echoedBy({ earlier, pressed: { press, at } }: { earlier: readonly FastPress[]; pressed: Pressed }) {
  return earlier.find(fastPress => {
    const elapsed = at - fastPress.at;
    const isForwardedEcho = press.source === KeySource.FORWARDED && elapsed < FORWARDED_ECHO_MILLISECONDS;
    const isRepeatedEcho =
      press.source === KeySource.FAST_PATH &&
      !fastPress.isRepeated &&
      elapsed >= REPEAT_ECHO_FROM_MILLISECONDS &&
      elapsed < REPEAT_ECHO_UNTIL_MILLISECONDS;
    const isSameTrigger = fastPress.trigger === press.trigger;
    return isSameTrigger && (isForwardedEcho || isRepeatedEcho);
  });
}

function hearPress({ state, pressed }: { state: PressState; pressed: Pressed }) {
  const { press, at } = pressed;
  const earlier = state.fastPresses.filter(fastPress => at - fastPress.at < FORWARDED_ECHO_MILLISECONDS);
  const isFastPath = press.source === KeySource.FAST_PATH;
  const echoed = echoedBy({
    earlier,
    pressed
  });
  if (echoed) {
    return {
      ...state,
      fastPresses: earlier.map(fastPress => ({
        ...fastPress,
        isRepeated: fastPress.isRepeated || (isFastPath && fastPress === echoed)
      })),
      verdict: PressVerdict.ECHO
    };
  }

  const fastPress: FastPress = {
    trigger: press.trigger,
    at,
    isRepeated: false
  };
  const fastPresses = isFastPath ? [...earlier, fastPress] : earlier;
  const isAskedAgain = press.trigger === KeyTrigger.TAP && state.phase === StartPhase.ASKED;
  if (isAskedAgain) {
    return {
      ...state,
      fastPresses,
      verdict: PressVerdict.ASKED_AGAIN
    };
  }

  // A hold asks for the pill as a tap does; letting go asks for nothing
  const isFirstAsked = press.trigger !== KeyTrigger.HOLD_STOP && state.phase === StartPhase.STARTING;
  return {
    phase: isFirstAsked ? StartPhase.ASKED : state.phase,
    fastPresses,
    verdict: PressVerdict.COUNTED
  };
}

/** What an event makes of the presses so far. */
export function stepPress({ state, event }: { state: PressState; event: PressEvent }) {
  const isLeaving = state.phase === StartPhase.LEAVING;
  if (isLeaving) {
    return {
      ...state,
      verdict: PressVerdict.LEFT_TO_COPY
    };
  }

  switch (event.kind) {
    case PressEventKind.LEFT:
      return {
        ...state,
        phase: StartPhase.LEAVING
      };
    case PressEventKind.PILL_UP:
      return {
        ...state,
        phase: StartPhase.UP
      };
    case PressEventKind.PRESSED:
      return hearPress({
        state,
        pressed: event
      });
  }
}
