import type { VoiceChoices } from "@gemini-live/protocol/view";

/** By name, so each voice keeps its place in the list whichever is in use. */
export function sortVoices(voices: VoiceChoices["voices"]) {
  return voices.toSorted((first, second) => first.name.localeCompare(second.name));
}
