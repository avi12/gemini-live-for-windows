// One connection's life, which only goes forward: what it sends and who hears of its end depend on it
export const ConnectionPhase = {
  // The server has not answered the setup: what is sent waits
  OPENING: "opening",
  LIVE: "live",
  // It says and sends nothing more
  OVER: "over"
} as const;
export type ConnectionPhase = (typeof ConnectionPhase)[keyof typeof ConnectionPhase];
