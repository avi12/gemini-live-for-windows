import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction, VoiceChoices } from "@gemini-live/protocol/view";

import { errorMessage } from "@/lib/error-message.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";

// Runs one step on Gemini's voice picker; a failure is said on the card rather than lost
function onPicker({ context, task, name }: { context: PillContext; task: () => Promise<void>; name: string }) {
  async function run() {
    try {
      await task();
    } catch (error) {
      context.deps.log(`${name} failed: ${errorMessage(error)}`);

      if (context.state.voicePicker) {
        context.state.voicePicker.problem = errorMessage(error);
      }
    }

    context.changed();
  }

  runInBackground({
    context,
    task: run(),
    name
  });
}

// Gemini puts the voice in use first and shuffles the rest: by name, each voice keeps its place, and the
// list opens scrolled to the one in use
function sortVoices(voices: VoiceChoices["voices"]) {
  return voices.toSorted((first, second) => first.name.localeCompare(second.name));
}

function openVoices(context: PillContext) {
  const { state, deps } = context;
  state.voicePicker = {
    voices: [],
    current: null,
    shown: null,
    playing: null,
    problem: null
  };
  context.changed();
  onPicker({
    context,
    name: "listing voices",
    async task() {
      const choices = await deps.voices.list();
      // Closed while they loaded
      if (!state.voicePicker) {
        await deps.voices.close();
        return;
      }

      state.voicePicker = {
        ...choices,
        voices: sortVoices(choices.voices),
        shown: choices.current,
        playing: null,
        problem: null
      };

      // Once the list is up, the voice in use speaks, as it does when the app's picker opens
      if (choices.current) {
        previewVoice({
          context,
          voice: choices.current
        });
      }
    }
  });
}

// Plays a voice's sample, leaving the marked voice as it is; the card shows it playing until the page
// answers, which it does once the sample has fallen silent
function previewVoice({ context, voice }: { context: PillContext; voice: string }) {
  const picker = context.state.voicePicker;
  if (!picker) {
    return;
  }

  picker.problem = null;
  picker.playing = voice;
  context.changed();
  onPicker({
    context,
    name: "previewing a voice",
    async task() {
      try {
        await context.deps.voices.preview(voice);
      } finally {
        // A later press may have started another voice
        const shownPicker = context.state.voicePicker;
        if (shownPicker?.playing === voice) {
          shownPicker.playing = null;
        }
      }
    }
  });
}

// Marks a voice on the card and plays its sample, as the app's picker does; Confirm keeps it
function selectVoice({ context, voice }: { context: PillContext; voice: string }) {
  const picker = context.state.voicePicker;
  if (!picker) {
    return;
  }

  picker.shown = voice;
  previewVoice({
    context,
    voice
  });
}

function useVoice({ context, voice }: { context: PillContext; voice: string }) {
  context.state.voicePicker = null;
  context.changed();
  onPicker({
    context,
    name: "changing the voice",
    async task() {
      await context.deps.voices.use(voice);
      context.deps.log(`voice -> ${voice}`);
    }
  });
}

function closeVoices(context: PillContext) {
  context.state.voicePicker = null;
  context.changed();
  onPicker({
    context,
    name: "closing the voices",
    async task() {
      await context.deps.voices.close();
    }
  });
}

// The voice card's presses
export function applyVoiceAction({ context, action }: { context: PillContext; action: PillAction }) {
  switch (action.kind) {
    case PillActionKind.OPEN_VOICES:
      openVoices(context);
      return true;
    case PillActionKind.SELECT_VOICE:
      selectVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.PREVIEW_VOICE:
      previewVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.USE_VOICE:
      useVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.CLOSE_VOICES:
      closeVoices(context);
      return true;
    default:
      return false;
  }
}
