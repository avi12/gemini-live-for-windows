import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { MessageChannel } from "node:worker_threads";
import type { MessagePort } from "node:worker_threads";

import { AudioCommandKind, AudioEventKind } from "@/media/audio/audio-protocol.ts";
import type { AudioEvent } from "@/media/audio/audio-protocol.ts";
import type { SessionGraph } from "@/media/audio/session/audio-session.ts";
import { pcm16BytesOf } from "@/media/audio/signal/test-signals.ts";
import type { Clock } from "@/media/clock.ts";

import { serveAudio } from "./audio-worker-host.ts";
import type { OpenGraphRequest } from "./audio-worker-host.ts";

const NUMBER_4 = 4;
const NUMBER_0_POINT_5 = 0.5;
const NUMBER_24_000 = 24_000;
const NUMBER_0_POINT_8 = 0.8;
const NUMBER_1280 = 1280;
const NUMBER_8 = 8;
const NUMBER_0_POINT_2 = 0.2;
const NUMBER_10 = 10;

const SETTLE_MILLISECONDS = 15;
const EVENT_TIMEOUT_MILLISECONDS = 2000;
const QUANTUM = 480;
const CHANNELS = 2;

const openPorts: MessagePort[] = [];

afterEach(() => {
  for (const port of openPorts.splice(0)) {
    port.close();
  }
});

function createGraph() {
  const state = {
    queued: 0,
    started: false,
    closed: false,
    isUnplugged: false,
    micFrames: new Array<Float32Array>()
  };
  const graph: SessionGraph = {
    sampleRate: 48_000,
    channels: CHANNELS,
    quantumSamples: QUANTUM,
    micSource: {
      read() {
        if (state.isUnplugged) {
          throw new Error(UNPLUGGED);
        }

        return state.micFrames.shift();
      }
    },
    speakerSink: {
      get queuedSamples() {
        return state.queued;
      },
      write(interleaved) {
        state.queued += interleaved.length / CHANNELS;
      },
      discard() {
        state.queued = 0;
      }
    },
    start() {
      state.started = true;
    },
    close() {
      state.closed = true;
    }
  };
  return {
    graph,
    state
  };
}

const MICROPHONE_OFF = "Microphone access is off";
const UNPLUGGED = "The microphone was unplugged";

// Every opening gives the same graph, unless `next` is there for the ones after the first
function setup({
  beforeOpen = () => Promise.resolve(),
  next
}: {
  beforeOpen?: () => Promise<void>;
  next?: SessionGraph;
} = {}) {
  const channel = new MessageChannel();
  openPorts.push(channel.port1, channel.port2);
  const ticks: (() => void)[] = [];
  let time = 0;
  const clock: Clock = {
    now: () => time,
    setInterval(tick) {
      ticks.push(tick);
      return () => ticks.splice(ticks.indexOf(tick), 1);
    }
  };
  const { graph, state } = createGraph();
  const requests: OpenGraphRequest[] = [];
  serveAudio({
    port: channel.port1,
    clock,
    async openGraph(request) {
      requests.push(request);
      await beforeOpen();
      const isFirst = requests.length === 1;
      return isFirst ? graph : (next ?? graph);
    }
  });
  const events: AudioEvent[] = [];
  channel.port2.on("message", event => events.push(event));

  async function send(command: unknown) {
    channel.port2.postMessage(command);
    await sleep(SETTLE_MILLISECONDS);
  }

  // Waits for an event rather than a fixed time: with the whole suite running, the reply can come
  // after the settle time, and a fixed wait made the test fail now and then
  async function eventOf(kind: AudioEvent["kind"]) {
    const deadline = Date.now() + EVENT_TIMEOUT_MILLISECONDS;
    while (Date.now() < deadline) {
      const found = events.find(event => event.kind === kind);
      if (found !== undefined) {
        return found;
      }

      await sleep(SETTLE_MILLISECONDS);
    }

    return undefined;
  }

  return {
    events,
    requests,
    state,
    send,
    eventOf,
    get ticks() {
      return ticks.length;
    },
    async runTicks(count: number) {
      for (let iTick = 0; iTick < count; iTick++) {
        time += NUMBER_10;
        for (const tick of ticks) {
          tick();
        }
      }
      await sleep(SETTLE_MILLISECONDS);
    }
  };
}

const START = {
  kind: AudioCommandKind.START,
  microphoneId: "device-1",
  speakerId: "speaker-1",
  isLoopback: false
} as const;

describe("audio worker host", () => {
  it("opens the graph for the device it was asked for, starts it and says so", async () => {
    const host = setup();
    await host.send(START);
    assert.notEqual(await host.eventOf(AudioEventKind.STARTED), undefined);
    assert.deepEqual(host.requests, [
      {
        microphoneId: "device-1",
        speakerId: "speaker-1",
        isLoopback: false
      }
    ]);
    assert.equal(host.state.started, true);
  });

  it("reports a graph that will not open as a failure with its message", async () => {
    const host = setup({ beforeOpen: () => Promise.reject(new Error(MICROPHONE_OFF)) });
    await host.send(START);
    await host.eventOf(AudioEventKind.FAILED);
    assert.deepEqual(host.events, [
      {
        kind: AudioEventKind.FAILED,
        message: MICROPHONE_OFF
      }
    ]);
  });

  it("plays on with the graph before when the next one will not open", async () => {
    const openings = [() => Promise.resolve(), () => Promise.reject(new Error(MICROPHONE_OFF))];
    const host = setup({ beforeOpen: () => openings.shift()?.() ?? Promise.resolve() });
    await host.send(START);
    await host.send(START);
    assert.notEqual(await host.eventOf(AudioEventKind.FAILED), undefined);
    assert.equal(host.state.closed, false);
    assert.equal(host.ticks, 1);
  });

  it("plays on with the graph before when the next one opens but will not start", async () => {
    const next = createGraph();
    const host = setup({
      next: {
        ...next.graph,
        start() {
          throw new Error(UNPLUGGED);
        }
      }
    });
    await host.send(START);
    await host.send(START);
    assert.notEqual(await host.eventOf(AudioEventKind.FAILED), undefined);
    assert.equal(host.state.closed, false);
    assert.equal(host.ticks, 1);
    assert.equal(next.state.closed, true);
  });

  it("tells the end of the graph before apart from a failure of the one that is opening", async () => {
    const opening = Promise.withResolvers<void>();
    const openings = [Promise.resolve(), opening.promise];
    const next = createGraph();
    const host = setup({
      beforeOpen: async () => openings.shift(),
      next: next.graph
    });
    await host.send(START);
    await host.send(START);
    host.state.isUnplugged = true;
    await host.runTicks(1);
    opening.resolve();
    await host.runTicks(1);
    assert.deepEqual(host.events, [
      { kind: AudioEventKind.STARTED },
      {
        kind: AudioEventKind.BROKEN,
        message: UNPLUGGED
      },
      { kind: AudioEventKind.STARTED }
    ]);
    assert.equal(next.state.started, true);
  });

  it("told to end while a graph opens, closes it unheard and only then acknowledges", async () => {
    const opening = Promise.withResolvers<void>();
    const host = setup({ beforeOpen: () => opening.promise });
    await host.send(START);
    await host.send({ kind: AudioCommandKind.DISPOSE });
    assert.deepEqual(host.events, []);

    opening.resolve();
    assert.notEqual(await host.eventOf(AudioEventKind.DISPOSED), undefined);
    assert.equal(host.state.closed, true);
    assert.equal(host.state.started, false);
    assert.equal(host.ticks, 0);

    await host.send(START);
    assert.equal(host.requests.length, 1);
  });

  it("streams mic chunks and levels out of the polling timer", async () => {
    const host = setup();
    await host.send(START);
    for (let iTick = 0; iTick < NUMBER_8; iTick++) {
      host.state.micFrames.push(new Float32Array(QUANTUM * CHANNELS).fill(NUMBER_0_POINT_2));
    }
    await host.runTicks(NUMBER_8);
    const chunks = host.events.filter(event => event.kind === AudioEventKind.MIC_CHUNK);
    assert.equal(chunks.length, 2);
    assert.equal(chunks[0]?.pcm16.length, NUMBER_1280);
    assert.ok(host.events.some(event => event.kind === AudioEventKind.MIC_LEVEL));
  });

  it("applies a mute sent before the graph was ready", async () => {
    const host = setup();
    await host.send({
      kind: AudioCommandKind.MUTE,
      isMuted: true
    });
    await host.send(START);
    for (let iTick = 0; iTick < NUMBER_4; iTick++) {
      host.state.micFrames.push(new Float32Array(QUANTUM * CHANNELS).fill(NUMBER_0_POINT_8));
    }
    await host.runTicks(NUMBER_4);
    const chunk = host.events.find(event => event.kind === AudioEventKind.MIC_CHUNK);
    assert.ok(chunk?.pcm16.every(byte => byte === 0));
  });

  it("queues played speech and drops it on flush", async () => {
    const host = setup();
    await host.send(START);
    await host.send({
      kind: AudioCommandKind.PLAY,
      pcm16: pcm16BytesOf(new Float32Array(NUMBER_24_000).fill(NUMBER_0_POINT_5))
    });
    await host.send({ kind: AudioCommandKind.FLUSH });
    assert.equal(host.state.queued, 0);
  });

  it("ignores play and flush before start without failing", async () => {
    const host = setup();
    await host.send({
      kind: AudioCommandKind.PLAY,
      pcm16: new Uint8Array(NUMBER_4)
    });
    await host.send({ kind: AudioCommandKind.FLUSH });
    assert.deepEqual(host.events, []);
  });

  it("disposes: stops the timer, closes the graph, acknowledges", async () => {
    const host = setup();
    await host.send(START);
    await host.send({ kind: AudioCommandKind.DISPOSE });
    assert.equal(host.state.closed, true);
    assert.equal(host.ticks, 0);
    assert.deepEqual(host.events.at(-1), { kind: AudioEventKind.DISPOSED });
  });

  it("answers a command it cannot read with a failure, and keeps serving", async () => {
    const host = setup();
    await host.send({
      kind: "explode",
      microphoneId: 3
    });
    assert.notEqual(await host.eventOf(AudioEventKind.FAILED), undefined);
    await host.send(START);
    assert.notEqual(await host.eventOf(AudioEventKind.STARTED), undefined);
  });
});
