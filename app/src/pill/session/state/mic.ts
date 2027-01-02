// The microphone as one state: what the person chose, and the hold that comes before it. `moveMic`
// (session-state.ts) applies it, and the running conversation hears what it says.

export const MicKind = {
  OPEN: "open",
  // By the person
  MUTED: "muted",
  // Shut until Gemini listens with no card in the way
  HELD: "held"
} as const;

export type Mic =
  | { kind: typeof MicKind.OPEN | typeof MicKind.MUTED }
  | {
      kind: typeof MicKind.HELD;
      // The person had muted it, so it stays shut once the hold ends
      isMutedAfter: boolean;
    };

export const MicEventKind = {
  // The Copilot key starts a conversation: a mute left from the last one never greets the next
  GREET: "greet",
  // A card opened, or a conversation is starting
  HOLD: "hold",
  // Gemini listens, with no card in the way
  RELEASE: "release",
  // The person's own mute and unmute, which also ends a hold: they said what they want
  CHOOSE: "choose"
} as const;

export type MicEvent =
  | { kind: typeof MicEventKind.GREET | typeof MicEventKind.HOLD | typeof MicEventKind.RELEASE }
  | {
      kind: typeof MicEventKind.CHOOSE;
      isMuted: boolean;
    };

export const OPEN_MIC: Mic = { kind: MicKind.OPEN };

export function isMicShut({ kind }: Mic) {
  return kind !== MicKind.OPEN;
}

function chosen({ isMuted }: { isMuted: boolean }) {
  const next: Mic = { kind: isMuted ? MicKind.MUTED : MicKind.OPEN };
  return next;
}

function held({ isMutedAfter }: { isMutedAfter: boolean }) {
  const next: Mic = {
    kind: MicKind.HELD,
    isMutedAfter
  };
  return next;
}

export function stepMic({ mic, event }: { mic: Mic; event: MicEvent }) {
  switch (event.kind) {
    case MicEventKind.GREET:
      return held({ isMutedAfter: false });
    case MicEventKind.HOLD:
      return mic.kind === MicKind.HELD ? mic : held({ isMutedAfter: mic.kind === MicKind.MUTED });
    case MicEventKind.RELEASE:
      return mic.kind === MicKind.HELD ? chosen({ isMuted: mic.isMutedAfter }) : mic;
    case MicEventKind.CHOOSE:
      return chosen(event);
  }
}
