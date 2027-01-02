import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, mock } from "node:test";

import { type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import { noop } from "@/lib/noop.ts";
import { FRAME_INTERVAL_MS, FRAME_REFRESH_MS } from "@/live/api/constants.ts";
import { createApiKeyEngine } from "@/live/engine/api-key-engine.ts";
import { createFakeAudio, createFakeNetwork, flush, TEST_KEY, TEST_MONITOR } from "@/live/fakes.ts";
import { createCaptionLog } from "@/pill/captions/caption-log.ts";

const FIRST_PICTURE = Uint8Array.of(1);
const CHANGED_PICTURE = Uint8Array.of(2);
const FIRST_WORDS = Uint8Array.of(1, 1);
const LAST_WORDS = Uint8Array.of(2, 2);
// As many as come before an unchanged picture is sent again anyway
const SECONDS_AFTER = FRAME_REFRESH_MS / FRAME_INTERVAL_MS - 2;

function base64(bytes: Uint8Array) {
  return Buffer.from(bytes).toString("base64");
}

function speech(pcm16: Uint8Array) {
  return {
    serverContent: {
      modelTurn: {
        parts: [
          {
            inlineData: {
              mimeType: "audio/pcm;rate=24000",
              data: base64(pcm16)
            }
          }
        ]
      }
    }
  };
}

// Each side's words, written down a piece at a time
function heard(text: string) {
  return {
    serverContent: {
      inputTranscription: {
        text
      }
    }
  };
}

function said(text: string) {
  return {
    serverContent: {
      outputTranscription: {
        text
      }
    }
  };
}

async function started() {
  const network = createFakeNetwork();
  const audio = createFakeAudio();
  const events: LiveEvent[] = [];
  let picture: Uint8Array = FIRST_PICTURE;
  let time = 0;
  const engine = createApiKeyEngine({
    config: {
      apiKey: () => TEST_KEY,
      model: "m",
      voice: "Kore"
    },
    monitor: TEST_MONITOR,
    audio: audio.audio,
    screen: {
      capture: () => Promise.resolve(picture)
    },
    log: noop,
    connect: network.connect,
    now: () => time
  });
  engine.onEvent(event => events.push(event));
  await engine.start();
  await flush();
  const first = network.sockets[0];
  assert.ok(first);

  function show(next: Uint8Array) {
    picture = next;
  }

  async function passSecond() {
    time += FRAME_INTERVAL_MS;
    mock.timers.tick(FRAME_INTERVAL_MS);
    await flush();
  }

  return {
    engine,
    network,
    audio,
    events,
    first,
    show,
    passSecond
  };
}

type Started = Awaited<ReturnType<typeof started>>;

function picturesOn(socket: Started["first"]) {
  return socket.sent.flatMap(message => {
    const picture = "realtimeInput" in message ? message.realtimeInput.video?.data : undefined;
    return picture === undefined ? [] : [picture];
  });
}

describe("api key engine races", () => {
  beforeEach(() => mock.timers.enable({ apis: ["setTimeout"] }));
  afterEach(() => mock.timers.reset());

  it("shows Gemini the screen that changed while the connection was being taken over", async () => {
    const { engine, network, first, show, passSecond } = await started();
    assert.deepEqual(picturesOn(first), [base64(FIRST_PICTURE)]);

    network.leaveUnanswered();
    first.serverSend({
      goAway: {}
    });
    await flush();
    const second = network.sockets[1];
    assert.ok(second);
    show(CHANGED_PICTURE);
    await passSecond();
    second.serverSend({
      setupComplete: {}
    });
    for (let iSecond = 0; iSecond < SECONDS_AFTER; iSecond++) {
      await passSecond();
    }

    const seen = [...picturesOn(first), ...picturesOn(second)];
    await engine.dispose();
    assert.ok(seen.includes(base64(CHANGED_PICTURE)), "the changed screen reaches Gemini");
  });

  it("plays the rest of an answer that a goAway comes in the middle of", async () => {
    const { engine, audio, first } = await started();
    first.serverSend(speech(FIRST_WORDS));
    first.serverSend({
      goAway: {
        timeLeft: "10s"
      }
    });
    first.serverSend(speech(LAST_WORDS));

    await engine.dispose();
    assert.deepEqual(audio.played, [FIRST_WORDS, LAST_WORDS], "the whole answer is heard");
  });

  it("keeps both captions whole when the person's own words are written down late", async () => {
    const { engine, events, first } = await started();
    first.serverSend(heard("What is the capital of"));
    first.serverSend(said("The capital"));
    first.serverSend(heard(" France?"));
    first.serverSend(said(" is Paris."));

    await engine.dispose();
    const captions = createCaptionLog({ onChange: noop });
    for (const event of events.filter(each => each.kind === LiveEventKind.TRANSCRIPT)) {
      captions.show(event);
    }

    assert.deepEqual(
      captions.lines.map(({ text }) => text),
      ["What is the capital of France?", "The capital is Paris."]
    );
  });

  it("gives Gemini what the person says while the connection is being taken over", async () => {
    const { engine, network, audio, first } = await started();
    network.leaveUnanswered();
    first.serverSend(said("The capital"));
    first.serverSend({
      goAway: {
        timeLeft: "50s"
      }
    });
    first.serverSend({
      serverContent: {
        interrupted: true
      }
    });
    await flush();
    const second = network.sockets[1];
    assert.ok(second, "the interruption starts the take-over, so the person is speaking");

    audio.emitChunk(FIRST_WORDS);
    audio.emitChunk(LAST_WORDS);
    second.serverSend({
      setupComplete: {}
    });
    await flush();
    const spoken = [...first.sent, ...second.sent].flatMap(message =>
      "realtimeInput" in message && message.realtimeInput.audio ? [message.realtimeInput.audio.data] : []
    );
    await engine.dispose();
    assert.deepEqual(spoken, [base64(FIRST_WORDS), base64(LAST_WORDS)]);
  });
});
