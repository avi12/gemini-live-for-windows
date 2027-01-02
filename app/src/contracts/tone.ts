// The short sounds that say, without a look at the pill, whether Gemini hears the person

export const Tone = {
  LISTENING: "listening",
  STOPPED: "stopped"
} as const;
export type Tone = (typeof Tone)[keyof typeof Tone];
