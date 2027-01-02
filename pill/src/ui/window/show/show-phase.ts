// The pill's show and hide as one phase. Its window (hidden or not), the region cut out of the window and
// the motion that plays all follow it, so none of them can be left half way.
export const ShowPhase = {
  // Nothing of the pill shows, and neither does its window
  HIDDEN: "hidden",
  // On its display, coming up
  RISING: "rising",
  // Where it rests, the window cut to what it shows
  RESTING: "resting",
  // Going down, in a window that stays until it is gone
  SINKING: "sinking"
} as const;
export type ShowPhase = (typeof ShowPhase)[keyof typeof ShowPhase];

export const ShowEvent = {
  // The pill is wanted, and its window sits on its display
  SHOW: "show",
  HIDE: "hide",
  // The motion is over: it played to its end, or went with a pill that was built again (the theme changed)
  SETTLED: "settled"
} as const;
export type ShowEvent = (typeof ShowEvent)[keyof typeof ShowEvent];

// What each event makes of each phase; one that is not listed changes nothing
const NEXT_PHASES: Record<ShowPhase, Partial<Record<ShowEvent, ShowPhase>>> = {
  [ShowPhase.HIDDEN]: {
    [ShowEvent.SHOW]: ShowPhase.RISING
  },
  [ShowPhase.RISING]: {
    [ShowEvent.HIDE]: ShowPhase.SINKING,
    [ShowEvent.SETTLED]: ShowPhase.RESTING
  },
  [ShowPhase.RESTING]: {
    [ShowEvent.HIDE]: ShowPhase.SINKING
  },
  [ShowPhase.SINKING]: {
    [ShowEvent.SHOW]: ShowPhase.RISING,
    [ShowEvent.SETTLED]: ShowPhase.HIDDEN
  }
};

export function nextShowPhase({ phase, event }: { phase: ShowPhase; event: ShowEvent }) {
  return NEXT_PHASES[phase][event] ?? phase;
}

// A motion plays; in the other phases the pill keeps the pose its last one ended in
export function isShowMoving(phase: ShowPhase) {
  return phase === ShowPhase.RISING || phase === ShowPhase.SINKING;
}
