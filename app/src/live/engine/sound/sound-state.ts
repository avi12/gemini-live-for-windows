// Whether a conversation still has its sound. `step` says what every event makes of it, and is the only
// place that does; sound.ts opens the devices again, or says that the conversation lost them.

export const SoundKind = {
  GOING: "going",
  // It broke off, and was asked for once more. Until something is heard, nobody knows that it is back
  REOPENING: "reopening",
  // That did not bring it back, or only for it to break off again
  LOST: "lost",
  // The conversation is over: nothing is opened, or missed, any more
  STOPPED: "stopped"
} as const;
export type SoundKind = (typeof SoundKind)[keyof typeof SoundKind];

export const SoundEventKind = {
  HEARD: "heard",
  BROKE: "broke",
  // The devices would not open again
  REFUSED: "refused",
  STOP: "stop"
} as const;
export type SoundEventKind = (typeof SoundEventKind)[keyof typeof SoundEventKind];

export function step({ state, event }: { state: SoundKind; event: SoundEventKind }) {
  if (event === SoundEventKind.STOP) {
    return SoundKind.STOPPED;
  }

  const isOver = state === SoundKind.LOST || state === SoundKind.STOPPED;
  if (isOver) {
    return state;
  }

  switch (event) {
    case SoundEventKind.HEARD:
      return SoundKind.GOING;
    case SoundEventKind.BROKE:
      return state === SoundKind.GOING ? SoundKind.REOPENING : SoundKind.LOST;
    case SoundEventKind.REFUSED:
      return state === SoundKind.REOPENING ? SoundKind.LOST : state;
  }
}
