// What is being said, as one state. `step` says what every event makes of it, and is the only place that
// does. Each new state is a stay of its own (see lib/state/machine.ts): what is said in it, and asked for
// to say it, is called off once another takes its place.

export const SpeakingKind = {
  // Nothing; a reply in Live's own voice goes by untouched
  IDLE: "idle",
  // The sentences that wait, one after another
  REPLY: "reply",
  // A voice's sample; the sentences wait for its end
  SAMPLE: "sample"
} as const;

export type Speaking<Sample> =
  | { kind: typeof SpeakingKind.IDLE | typeof SpeakingKind.REPLY }
  | {
      kind: typeof SpeakingKind.SAMPLE;
      sample: Sample;
    };

export const SpeakingEventKind = {
  // Sentences wait to be said
  SENTENCES: "sentences",
  PLAY_SAMPLE: "playSample",
  STOP_SAMPLE: "stopSample",
  // A sample was heard to its end, and so were all sentences
  SAMPLE_SAID: "sampleSaid",
  ALL_SAID: "allSaid",
  // A barge-in, or the end
  CUT: "cut"
} as const;

export type SpeakingEvent<Sample> =
  | {
      kind:
        | typeof SpeakingEventKind.SENTENCES
        | typeof SpeakingEventKind.STOP_SAMPLE
        | typeof SpeakingEventKind.ALL_SAID
        | typeof SpeakingEventKind.CUT;
    }
  | {
      kind: typeof SpeakingEventKind.PLAY_SAMPLE | typeof SpeakingEventKind.SAMPLE_SAID;
      sample: Sample;
    };

export function step<Sample>({ state, event }: { state: Speaking<Sample>; event: SpeakingEvent<Sample> }) {
  switch (event.kind) {
    case SpeakingEventKind.SENTENCES:
      return state.kind === SpeakingKind.IDLE ? { kind: SpeakingKind.REPLY } : state;
    case SpeakingEventKind.PLAY_SAMPLE:
      return {
        kind: SpeakingKind.SAMPLE,
        sample: event.sample
      };
    case SpeakingEventKind.STOP_SAMPLE:
      return state.kind === SpeakingKind.SAMPLE ? { kind: SpeakingKind.REPLY } : state;
    case SpeakingEventKind.SAMPLE_SAID: {
      const isItsEnd = state.kind === SpeakingKind.SAMPLE && state.sample === event.sample;
      return isItsEnd ? { kind: SpeakingKind.REPLY } : state;
    }
    case SpeakingEventKind.ALL_SAID:
      return state.kind === SpeakingKind.REPLY ? { kind: SpeakingKind.IDLE } : state;
    case SpeakingEventKind.CUT:
      return state.kind === SpeakingKind.IDLE ? state : { kind: SpeakingKind.IDLE };
    default:
      return state;
  }
}
