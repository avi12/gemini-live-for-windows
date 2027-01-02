import { createMachine } from "@/lib/state/machine.ts";
import type { Change } from "@/lib/state/machine.ts";
import type { AudioDuplex } from "@/live/ports.ts";

import { SoundEventKind, SoundKind, step } from "./sound-state.ts";

// What the pill says when the sound is gone for good
export const SOUND_LOST_REASON =
  "The microphone or speaker stopped working. Check that they are connected and press Win+C to start again.";

/**
 * Keeps a conversation's sound: when it breaks off, a headset being unplugged, say, the devices are opened
 * once more. `onLost` hears of it when that does not bring it back.
 */
export function keepSound({ audio, onLost }: { audio: AudioDuplex; onLost: () => void }) {
  const machine = createMachine<SoundKind, SoundEventKind>({
    initial: SoundKind.GOING,
    step,
    stayOf: state => state,
    follow
  });

  function follow({ last, state, signal }: Change<SoundKind, SoundEventKind>) {
    if (state === last) {
      return;
    }

    if (state === SoundKind.REOPENING) {
      void reopen(signal);
    }

    if (state === SoundKind.LOST) {
      onLost();
    }
  }

  async function reopen(signal: AbortSignal) {
    try {
      await audio.followDevices();
    } catch {
      if (!signal.aborted) {
        machine.send(SoundEventKind.REFUSED);
      }
    }
  }

  const unsubscribes = [
    audio.onFailure(() => machine.send(SoundEventKind.BROKE)),
    // The microphone streams also while it is muted, as silence
    audio.onMicChunk(() => machine.send(SoundEventKind.HEARD))
  ];

  return {
    stop() {
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }

      machine.send(SoundEventKind.STOP);
    }
  };
}
