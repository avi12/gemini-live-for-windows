import { Tone } from "@/contracts/tone.ts";
import type { PillContext } from "@/pill/context.ts";
import { isMicShut } from "@/pill/session/state/mic.ts";
import { isListening, isLive } from "@/pill/session/state/session.ts";

// Says by a tone that Gemini hears the person, and that it no longer does. Runs on every change of the
// state. Once per time the pill is up: a reconnection, another voice or engine, a card and the person's own
// mute stay quiet, and a start that never got to listen has no end to tell of.
export function followTones({ state, deps }: PillContext) {
  const isHeard = isListening(state.session) && !isMicShut(state.mic);
  const isBeginning = isHeard && !state.isToldOfListening;
  if (isBeginning) {
    state.isToldOfListening = true;
    deps.playTone(Tone.LISTENING);
    return;
  }

  const isEnding = state.isToldOfListening && !isLive(state.session);
  if (isEnding) {
    state.isToldOfListening = false;
    deps.playTone(Tone.STOPPED);
  }
}
