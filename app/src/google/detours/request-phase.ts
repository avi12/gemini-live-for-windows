// What becomes of a request the person makes of Live, as one phase. `step` says what every event makes
// of it, and is the only place that does; the settling timer and the detours follow it.

export const RequestPhase = {
  QUIET: "quiet",
  // The person may go on talking: what they said is looked at once it has stopped changing
  SETTLING: "settling",
  // A request is being answered by text
  WORKING: "working",
  // The conversation has ended, and with it whatever was asked
  OVER: "over"
} as const;
export type RequestPhase = (typeof RequestPhase)[keyof typeof RequestPhase];

export const RequestEvent = {
  HEARD: "heard",
  SETTLED: "settled",
  TAKEN: "taken",
  ANSWERED: "answered",
  END: "end"
} as const;
export type RequestEvent = (typeof RequestEvent)[keyof typeof RequestEvent];

export function canTake(phase: RequestPhase) {
  return phase === RequestPhase.QUIET || phase === RequestPhase.SETTLING;
}

export function step({ phase, event }: { phase: RequestPhase; event: RequestEvent }) {
  const isOver = phase === RequestPhase.OVER || event === RequestEvent.END;
  if (isOver) {
    return RequestPhase.OVER;
  }

  switch (event) {
    case RequestEvent.HEARD:
      return phase === RequestPhase.WORKING ? phase : RequestPhase.SETTLING;
    case RequestEvent.SETTLED:
      return phase === RequestPhase.SETTLING ? RequestPhase.QUIET : phase;
    case RequestEvent.TAKEN:
      return RequestPhase.WORKING;
    // What was asked meanwhile gets its turn
    case RequestEvent.ANSWERED:
      return phase === RequestPhase.WORKING ? RequestPhase.SETTLING : phase;
  }
}
