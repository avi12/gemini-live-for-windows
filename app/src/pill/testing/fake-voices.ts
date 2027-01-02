import type { VoiceChoices } from "@gemini-live/protocol/view";

import type { VoicesPort } from "@/pill/ports.ts";

// A voices port whose presses land in `calls` under its name
export function createFakeVoices({
  name,
  calls,
  list,
  answered,
  silent,
  isOutdated
}: {
  name: string;
  calls: string[];
  list: () => VoiceChoices;
  // When Google has answered a request for the list
  answered: () => Promise<void>;
  // When the sample asked for just now falls silent
  silent: () => Promise<void>;
  isOutdated: () => boolean;
}) {
  function note(call: string) {
    calls.push(`${name} ${call}`);
    return Promise.resolve();
  }

  return {
    async list({ isOnAccount }) {
      await note(isOnAccount ? "list account" : "list");
      return {
        choices: list(),
        isOutdated: isOutdated()
      };
    },
    async refetch() {
      await note("refetch");
      await answered();
      return list();
    },
    async preview(voice) {
      const sample = silent();
      await note(`preview ${voice}`);
      await sample;
    },
    use: voice => note(`use ${voice}`),
    close: () => note("close")
  } satisfies VoicesPort;
}
