import { GlowMode } from "@gemini-live/protocol/view";

import { keptAcrossSwaps } from "@/lib/kept-across-swaps.ts";
import { view } from "@/lib/view.svelte.ts";

const QUIET_LEVEL = 0.02;
const LEVEL_BOOST = 3;

class HeldLevel {
  level = $state(0);
  isUser = $state(false);
}

const held = keptAcrossSwaps({
  name: "lib/voice-level",
  create: () => new HeldLevel()
});

export const voice = {
  // The level as the pill shows it: speech is quiet on the raw scale, so it is boosted
  get loudness() {
    const isFollowing = view.glow.mode === GlowMode.LEVEL;
    if (!isFollowing) {
      return 0;
    }

    return Math.min(1, held.level * LEVEL_BOOST);
  },
  get isUser() {
    return held.isUser;
  }
};

export function holdVoiceLevel() {
  $effect(() => {
    const { mode, level, isUser } = view.glow;
    const isFollowing = mode === GlowMode.LEVEL;
    const isUserQuiet = isUser && level < QUIET_LEVEL;
    const isSkipped = !isFollowing || isUserQuiet;
    if (isSkipped) {
      return;
    }

    held.level = level;
    held.isUser = isUser;
  });
}
