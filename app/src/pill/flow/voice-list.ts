import type { PillVoicePicker } from "@gemini-live/protocol/view";

// What the voice card lists, filled in place as Google answers. A new list is a new object, so an answer
// to an older one is told apart by identity.
export interface VoiceList extends Omit<PillVoicePicker, "isAdding" | "isTrial" | "playing"> {
  // The sample that plays. Every press is its own object, also for the same voice again, so a sample that
  // was cut short never takes the mark off the one that took its place
  sample: { voice: string } | null;
}

// The list has come, and the voice is not on it. One that is still on its way says nothing about any voice
export function isLacking({ list, voice }: { list: VoiceList; voice: string }) {
  const isFilled = list.voices.length > 0;
  return isFilled && !list.voices.some(({ name }) => name === voice);
}

export function unfilledList() {
  const list: VoiceList = {
    voices: [],
    current: null,
    shown: null,
    sample: null,
    problem: null,
    isRefreshing: false
  };
  return list;
}
