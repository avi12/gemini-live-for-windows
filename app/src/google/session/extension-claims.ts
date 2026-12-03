import fileSystem from "node:fs/promises";

import { type ExtensionInstance, InstanceVerdict } from "@gemini-live/protocol/link";
import { z } from "@gemini-live/protocol/zod";

import type { Logger } from "@/google/ports.ts";
import { writeFileAtomic } from "@/lib/atomic-file.ts";
import { errorMessage } from "@/lib/error-message.ts";

// Beside the app's settings, so the browser the user last added the extension to is remembered
// across restarts
export const CLAIM_FILE = "extension-claim.json";

// The install the user added last: the one that serves the session
const claimSchema = z.object({
  id: z.string().min(1),
  claimedAt: z.number()
});
type Claim = z.infer<typeof claimSchema>;

// Where the claim is kept; an in-memory one for tests and when no file is given
export interface ClaimStore {
  load(): Promise<Claim | undefined>;
  save(claim: Claim): Promise<void>;
}

export function createClaimFile({ filePath, log }: { filePath: string; log: Logger }) {
  return {
    async load() {
      try {
        const parsed = claimSchema.safeParse(JSON.parse(await fileSystem.readFile(filePath, "utf8")));
        return parsed.success ? parsed.data : undefined;
      } catch {
        // No claim yet
        return undefined;
      }
    },
    async save(claim) {
      try {
        await writeFileAtomic({
          filePath,
          content: JSON.stringify(claim)
        });
      } catch (error) {
        log.write(`session link: the extension's claim was not saved: ${errorMessage(error)}`);
      }
    }
  } satisfies ClaimStore;
}

export function createMemoryClaims() {
  const kept: { claim: Claim | undefined } = { claim: undefined };
  return {
    load: async () => kept.claim,
    async save(claim) {
      kept.claim = claim;
    }
  } satisfies ClaimStore;
}

// The newest claim wins: an install the user added after the claim we know takes over, and every
// other install is retired. Without any claim nobody is retired, so two browsers still block.
export function judgeInstance({ stored, announced }: { stored: Claim | undefined; announced: ExtensionInstance }) {
  const { id, claimedAt } = announced;
  const isNewClaim = claimedAt !== null && (stored === undefined || claimedAt > stored.claimedAt);
  if (isNewClaim) {
    return {
      verdict: InstanceVerdict.SERVE,
      claim: {
        id,
        claimedAt
      },
      isTakingOver: true
    };
  }

  const isOutclaimed = stored !== undefined && stored.id !== id;
  return {
    verdict: isOutclaimed ? InstanceVerdict.RETIRE : InstanceVerdict.SERVE,
    claim: stored,
    isTakingOver: false
  };
}

// Judges each announced install against the remembered claim, and keeps the claim current
export function createExtensionClaims({ store }: { store: ClaimStore }) {
  const state: { loading: Promise<Claim | undefined> | undefined } = { loading: undefined };

  return {
    async judge(announced: ExtensionInstance) {
      state.loading ??= store.load();
      const judged = judgeInstance({
        stored: await state.loading,
        announced
      });
      if (judged.isTakingOver && judged.claim) {
        state.loading = Promise.resolve(judged.claim);
        await store.save(judged.claim);
      }

      return judged;
    }
  };
}
