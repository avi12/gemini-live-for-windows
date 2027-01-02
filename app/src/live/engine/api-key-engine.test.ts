import assert from "node:assert/strict";
import { afterEach, describe, it, mock } from "node:test";

import { EngineKind, type LiveEvent, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { FRAME_INTERVAL_MS } from "@/live/api/constants.ts";
import { createApiKeyEngine } from "@/live/engine/api-key-engine.ts";
import {
  createFakeAudio,
  createFakeNetwork,
  createFakeScreen,
  flush,
  FRAME_BYTES,
  PCM_BASE64,
  PCM_BYTES,
  TEST_KEY,
  TEST_MONITOR
} from "@/live/fakes.ts";

const MIC_RMS = 0.5;
const LOUD_RMS = 0.9;
const SPEAKER_RMS = 0.3;
const IDLE_TICKS = 3;

function setup() {
  const network = createFakeNetwork();
  const audio = createFakeAudio();
  const screen = createFakeScreen([new Uint8Array([1]), new Uint8Array([2])]);
  const engine = createApiKeyEngine({
    config: {
      apiKey: () => TEST_KEY,
      model: "m",
      voice: "Kore"
    },
    monitor: TEST_MONITOR,
    audio: audio.audio,
    screen: screen.source,
    log: () => undefined,
    connect: network.connect
  });
  const events: LiveEvent[] = [];
  engine.onEvent(event => {
    events.push(event);
  });
  return {
    engine,
    network,
    audio,
    screen,
    events
  };
}

async function started() {
  mock.timers.enable({ apis: ["setInterval", "setTimeout"] });
  const fixture = setup();
  await fixture.engine.start();
  const socket = fixture.network.sockets[0];
  assert.ok(socket);
  return {
    ...fixture,
    socket
  };
}

describe("api key engine", () => {
  afterEach(() => mock.timers.reset());

  it("is the API-key engine and reports levels", () => {
    const { engine } = setup();
    assert.equal(engine.kind, EngineKind.API_KEY);
    assert.equal(engine.reportsLevels, true);
  });

  it("starts the connection, then audio, then frames", async () => {
    const { engine, audio, socket } = await started();
    await flush();
    assert.deepEqual(audio.calls, ["start"]);
    assert.equal(socket.sent.length, 2);
    await engine.dispose();
  });

  it("sends mic chunks upstream", async () => {
    const { engine, audio, socket } = await started();
    audio.emitChunk(FRAME_BYTES);
    assert.ok(socket.sent.some(message => "realtimeInput" in message && message.realtimeInput.audio));
    await engine.dispose();
  });

  it("plays model audio and flushes on interrupted", async () => {
    const { engine, audio, socket } = await started();
    socket.serverSend({
      serverContent: {
        interrupted: true,
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: PCM_BASE64
              }
            }
          ]
        }
      }
    });
    assert.deepEqual(audio.played, [PCM_BYTES]);
    assert.ok(audio.calls.includes("flush"));
    await engine.dispose();
  });

  it("emits whole utterances, each side's its own", async () => {
    const { engine, socket, events } = await started();
    socket.serverSend({
      serverContent: {
        inputTranscription: {
          text: " What is"
        }
      }
    });
    socket.serverSend({
      serverContent: {
        inputTranscription: {
          text: " this? "
        }
      }
    });
    socket.serverSend({
      serverContent: {
        outputTranscription: {
          text: "A cat."
        }
      }
    });
    const transcripts = events.filter(event => event.kind === LiveEventKind.TRANSCRIPT);
    assert.deepEqual(transcripts, [
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 0,
        text: "What is",
        isUser: true
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 0,
        text: "What is this?",
        isUser: true
      },
      {
        kind: LiveEventKind.TRANSCRIPT,
        utterance: 1,
        text: "A cat.",
        isUser: false
      }
    ]);
    await engine.dispose();
  });

  it("starts both sides' words anew once the answer is over", async () => {
    const { engine, socket, events } = await started();
    for (const [question, answer] of [
      ["Where is it?", "In Paris."],
      ["And now?", "In Rome."]
    ]) {
      socket.serverSend({
        serverContent: {
          inputTranscription: {
            text: question
          }
        }
      });
      socket.serverSend({
        serverContent: {
          outputTranscription: {
            text: answer
          }
        }
      });
      socket.serverSend({
        serverContent: {
          turnComplete: true
        }
      });
    }

    const transcripts = events.filter(event => event.kind === LiveEventKind.TRANSCRIPT);
    assert.deepEqual(
      transcripts.map(({ text }) => text),
      ["Where is it?", "In Paris.", "And now?", "In Rome."]
    );
    const utterances = new Set(transcripts.map(({ utterance }) => utterance));
    assert.equal(utterances.size, transcripts.length, "each is an utterance of its own");
    await engine.dispose();
  });

  it("reports levels per speaker and zeroes a muted mic", async () => {
    const { engine, audio, events } = await started();
    audio.emitMicLevel(MIC_RMS);
    engine.isMuted = true;
    audio.emitMicLevel(LOUD_RMS);
    audio.emitSpeakerLevel(SPEAKER_RMS);
    const levels = events.filter(event => event.kind === LiveEventKind.LEVEL);
    assert.deepEqual(levels, [
      {
        kind: LiveEventKind.LEVEL,
        rms: MIC_RMS,
        isUser: true
      },
      {
        kind: LiveEventKind.LEVEL,
        rms: 0,
        isUser: true
      },
      {
        kind: LiveEventKind.LEVEL,
        rms: SPEAKER_RMS,
        isUser: false
      }
    ]);
    assert.equal(audio.audio.isMuted, true);
    await engine.dispose();
  });

  it("forwards session status and the end of the conversation", async () => {
    const { engine, socket, events } = await started();
    socket.serverSend({
      goAway: {}
    });
    await flush();
    assert.deepEqual(
      events.map(event => event.kind),
      [LiveEventKind.STATUS, LiveEventKind.STATUS]
    );
    const second = events[1];
    assert.ok(second?.kind === LiveEventKind.STATUS && second.status === LiveStatus.LISTENING);
    await engine.dispose();
  });

  it("ends when the server closes", async () => {
    const { engine, socket, events } = await started();
    socket.serverClose({
      code: 1011,
      reason: "Quota exceeded"
    });
    assert.deepEqual(events, [
      {
        kind: LiveEventKind.ENDED,
        reason: "Quota exceeded"
      }
    ]);
    await engine.dispose();
  });

  it("sends a still every interval and drops the region when another display is shared", async () => {
    const { engine, screen, socket } = await started();
    await flush();
    mock.timers.tick(FRAME_INTERVAL_MS);
    await flush();
    assert.equal(screen.targets.length, 2);
    engine.region = {
      x: 1,
      y: 1,
      width: 5,
      height: 5
    };
    engine.share({
      ...TEST_MONITOR,
      deviceName: "DISPLAY2",
      index: 2
    });
    assert.equal(engine.region, undefined);
    assert.equal(engine.monitor.index, 2);
    // The unchanged still above backed the loop off by one extra step
    mock.timers.tick(FRAME_INTERVAL_MS * 2);
    await flush();
    assert.equal(screen.targets.at(-1)?.monitor.index, 2);
    assert.ok(socket.sent.some(message => "realtimeInput" in message && message.realtimeInput.video));
    await engine.dispose();
  });

  it("disposes the screen loop and audio before closing the socket", async () => {
    const { engine, audio, screen, socket } = await started();
    await flush();
    await engine.dispose();
    const captured = screen.targets.length;
    mock.timers.tick(FRAME_INTERVAL_MS * IDLE_TICKS);
    await flush();
    assert.equal(screen.targets.length, captured);
    assert.ok(audio.calls.includes("dispose"));
    assert.deepEqual(socket.closes, [
      {
        code: 1000,
        reason: "bye"
      }
    ]);
  });
});
