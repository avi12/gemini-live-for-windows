import { errorMessage } from "@/lib/error-message.ts";

/**
 * Runs every step of letting go, also after one that fails: an app that was told to go has to go, and a
 * step left out would hold on to what the next copy needs. Never throws.
 */
export function letGoOfAll({ steps, log }: { steps: readonly (() => void)[]; log: (message: string) => void }) {
  for (const step of steps) {
    try {
      step();
    } catch (error) {
      log(`leaving: ${errorMessage(error)}`);
    }
  }
}
