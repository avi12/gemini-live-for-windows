import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ConnectionPhase } from "@/anonymous/session/connection/connection-phase.ts";
import { createLiveConnection } from "@/anonymous/session/connection/live-connection.ts";
import { AnonymousFailure } from "@/anonymous/session/constants.ts";
import { createFakeTokens, createFakeWire, frameDownlink, STARTED_PAYLOAD } from "@/anonymous/session/fakes.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { flush } from "@/live/fakes.ts";

// Every end a connection can come to, in every phase of its life: who hears of it

const SETTLE_TURNS = 8;
const SETUP_TIMEOUT_MS = 10_000;
const MIC_CHUNK_BYTES = 1280;
const SERVER_ERROR: unknown = JSON.parse('{"__sm__":{"status":[[[13,"Internal error encountered."]]]}}');

const Listener = {
  OPENER: "opener",
  SESSION: "session"
} as const;

async function settle() {
  for (let i = 0; i < SETTLE_TURNS; i += 1) {
    await flush();
  }
}

async function build(phase: ConnectionPhase) {
  const wire = createFakeWire();
  const heard: string[] = [];
  const connection = createLiveConnection({
    fetch: wire.fetch,
    tokens: createFakeTokens().provider,
    now: () => 0,
    timeZone: () => "UTC",
    setupTimeoutMs: SETUP_TIMEOUT_MS,
    log: () => undefined,
    onEvent: () => undefined,
    onLost: ({ failure }) => heard.push(`${Listener.SESSION} ${failure}`)
  });
  async function open() {
    try {
      await connection.open();
    } catch (error) {
      heard.push(`${Listener.OPENER} ${errorMessage(error).split(":")[0]}`);
    }
  }

  const opening = open();
  await settle();

  if (phase === ConnectionPhase.LIVE) {
    wire.serve(frameDownlink([[1, STARTED_PAYLOAD]]));
    await opening;
  }

  return {
    wire,
    connection,
    heard,
    opening
  };
}

type Parts = Awaited<ReturnType<typeof build>>;

const ENDS = [
  {
    name: "the server's error",
    failure: AnonymousFailure.SESSION_ERROR,
    heard: {
      [ConnectionPhase.OPENING]: [Listener.OPENER],
      [ConnectionPhase.LIVE]: [Listener.SESSION]
    },
    // Said twice, as the server may
    end: ({ wire }: Parts) =>
      wire.serve(
        frameDownlink([
          [2, SERVER_ERROR],
          [3, SERVER_ERROR]
        ])
      )
  },
  {
    name: "our own stop",
    failure: AnonymousFailure.SESSION_CLOSED,
    heard: {
      [ConnectionPhase.OPENING]: [Listener.OPENER],
      // Whoever stops an open one knows
      [ConnectionPhase.LIVE]: []
    },
    end: ({ connection }: Parts) => connection.stop()
  }
];

describe("one connection's life", () => {
  for (const { name, failure, heard, end } of ENDS) {
    for (const phase of [ConnectionPhase.OPENING, ConnectionPhase.LIVE]) {
      it(`tells the right one, once, of ${name} while ${phase}, and sends nothing more`, async () => {
        const parts = await build(phase);
        end(parts);
        await settle();
        // Over already: nobody hears of it
        parts.connection.stop();
        await parts.opening;
        assert.deepEqual(
          parts.heard,
          heard[phase].map(listener => `${listener} ${failure}`)
        );

        const sent = parts.wire.posts.length;
        parts.connection.sendAudio(new Uint8Array(MIC_CHUNK_BYTES));
        await settle();
        assert.equal(parts.wire.posts.length, sent);
      });
    }
  }
});
