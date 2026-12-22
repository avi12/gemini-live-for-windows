import { GlowMode } from "@gemini-live/protocol/view";
import { z } from "@gemini-live/protocol/zod";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { view } from "@/lib/view.svelte.ts";

class HeldLevel {
  level = $state(0);
  isUser = $state(false);
}

const held = keptAcrossSwaps({
  name: "lib/voice-level",
  schema: z.object({
    level: z.number(),
    isUser: z.boolean()
  }),
  create: () => new HeldLevel()
});

export const voice = {
  // The level as the pill shows it, already on the Google app's 0..1 decibel scale
  get loudness() {
    const isFollowing = view.glow.mode === GlowMode.LEVEL;
    if (!isFollowing) {
      return 0;
    }

    return held.level;
  },
  get isUser() {
    return held.isUser;
  }
};

export function holdVoiceLevel() {
  $effect(() => {
    const { mode, level, isUser } = view.glow;
    const isFollowing = mode === GlowMode.LEVEL;
    // A user at level 0 is below -50 dBFS, the same quiet the app's followGlow leaves to Gemini
    const isUserQuiet = isUser && level === 0;
    const isSkipped = !isFollowing || isUserQuiet;
    if (isSkipped) {
      return;
    }

    held.level = level;
    held.isUser = isUser;
  });
}
