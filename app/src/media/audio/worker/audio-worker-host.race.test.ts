import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { noop } from "@/lib/noop.ts";
import { SPEAKER_RATE } from "@/live/api/constants.ts";
import { AudioCommandKind, AudioEventKind } from "@/media/audio/audio-protocol.ts";
import type { AudioEvent } from "@/media/audio/audio-protocol.ts";
import type { SessionGraph } from "@/media/audio/session/audio-session.ts";
import { pcm16BytesOf, rootMeanSquare, sine } from "@/media/audio/signal/test-signals.ts";
import type { Clock } from "@/media/clock.ts";

import { serveAudio } from "./audio-worker-host.ts";

const GRAPH_RATE = 48_000;
const QUANTUM_SAMPLES = 480;
const SPEECH_HERTZ = 440;
const LONG_ANSWER_SECONDS = 1;
// Less than the speaker's lead, so one tick hands all of it to the graph
const SHORT_ANSWER_SECONDS = 0.04;
// More than the time between two level reports
const TICK_MILLISECONDS = 40;
const TICKS_AFTER_THE_MOVE = 5;
const LOUD_RMS = 0.1;

// A graph that has played everything it was given by the next tick
function createGraph() {
  const written: Float32Array[] = [];
  let queued = 0;
  let isBroken = false;
  let closings = 0;

  function touch() {
    if (isBroken) {
      throw new Error("The headset was unplugged");
    }
  }

  const graph: SessionGraph = {
    sampleRate: GRAPH_RATE,
    channels: 1,
    quantumSamples: QUANTUM_SAMPLES,
    micSource: {
      read: () => undefined
    },
    speakerSink: {
      get queuedSamples() {
        touch();
        return queued;
      },
      write(interleaved) {
        written.push(interleaved.slice());
        queued += interleaved.length;
      },
      discard() {
        touch();
        queued = 0;
      }
    },
    start: noop,
    close() {
      closings += 1;
    }
  };
  return {
    graph,
    written,
    get closings() {
      return closings;
    },
    breakOff() {
      isBroken = true;
    },
    playOut() {
      queued = 0;
    }
  };
}

function setup() {
  const graphs = [createGraph(), createGraph()];
  const events: AudioEvent[] = [];
  const ticks = new Set<() => void>();
  let time = 0;
  let opened = 0;
  let receive: (message: unknown) => void = noop;
  const clock: Clock = {
    now: () => time,
    setInterval(tick) {
      ticks.add(tick);
      return () => ticks.delete(tick);
    }
  };
  serveAudio({
    port: {
      postMessage: event => events.push(event),
      on(_event, listener) {
        receive = listener;
      }
    },
    clock,
    async openGraph() {
      const next = graphs[opened];
      opened += 1;
      assert.ok(next);
      return next.graph;
    }
  });

  async function openOn(speakerId: string | null) {
    receive({
      kind: AudioCommandKind.START,
      microphoneId: null,
      speakerId,
      isLoopback: false
    });
    await new Promise(setImmediate);
    assert.equal(events.at(-1)?.kind === AudioEventKind.FAILED, false);
  }

  function tick() {
    time += TICK_MILLISECONDS;
    for (const graph of graphs) {
      graph.playOut();
    }
    for (const poll of ticks) {
      poll();
    }
  }

  return {
    graphs,
    events,
    flush: () => receive({ kind: AudioCommandKind.FLUSH }),
    play: (seconds: number) =>
      receive({
        kind: AudioCommandKind.PLAY,
        pcm16: pcm16BytesOf(
          sine({
            frequency: SPEECH_HERTZ,
            sampleRate: SPEAKER_RATE,
            seconds
          })
        )
      }),
    openOn,
    tick
  };
}

function lastSpeakerLevel(events: readonly AudioEvent[]) {
  return events.findLast(event => event.kind === AudioEventKind.SPEAKER_LEVEL)?.rms;
}

describe("another speaker chosen while Gemini talks", () => {
  it("goes on with the rest of the answer on the new speaker", async () => {
    const { graphs, play, openOn, tick } = setup();
    await openOn(null);
    play(LONG_ANSWER_SECONDS);
    tick();

    await openOn("headphones");
    for (let iTick = 0; iTick < TICKS_AFTER_THE_MOVE; iTick++) {
      tick();
    }

    const isHeardOnNew = graphs[1]?.written.some(samples => rootMeanSquare(samples) > LOUD_RMS);
    assert.equal(isHeardOnNew, true, "the rest of the answer is heard on the new speaker");
  });

  it("lets the glow go dark once nothing is said any more", async () => {
    const { events, play, openOn, tick } = setup();
    await openOn(null);
    play(SHORT_ANSWER_SECONDS);
    tick();
    assert.ok((lastSpeakerLevel(events) ?? 0) > LOUD_RMS);

    await openOn("headphones");
    for (let iTick = 0; iTick < TICKS_AFTER_THE_MOVE; iTick++) {
      tick();
    }

    assert.equal(lastSpeakerLevel(events), 0, "the last speaker level reported is silence");
  });
});

describe("a graph that breaks off while Gemini talks", () => {
  function isHeardOn(graph: ReturnType<typeof createGraph> | undefined) {
    return graph?.written.some(samples => rootMeanSquare(samples) > LOUD_RMS);
  }

  it("is closed at once and goes dark, and the answer goes on once another opens", async () => {
    const { graphs, events, play, openOn, tick } = setup();
    await openOn(null);
    play(SHORT_ANSWER_SECONDS);
    tick();
    graphs[0]?.breakOff();
    tick();
    assert.equal(graphs[0]?.closings, 1);
    assert.equal(lastSpeakerLevel(events), 0);

    // What comes down while nothing is open waits
    play(LONG_ANSWER_SECONDS);
    await openOn(null);
    tick();
    assert.equal(isHeardOn(graphs[1]), true);
    assert.equal(graphs[0]?.closings, 1);
  });

  it("says nothing on the next one of an answer that was interrupted meanwhile", async () => {
    const { graphs, play, flush, openOn, tick } = setup();
    await openOn(null);
    play(LONG_ANSWER_SECONDS);
    graphs[0]?.breakOff();
    tick();
    flush();

    await openOn(null);
    tick();
    assert.equal(isHeardOn(graphs[1]), false);
  });

  it("is told apart from a failure of the one that opens, also when an interruption finds it out", async () => {
    const { graphs, events, flush, openOn } = setup();
    await openOn(null);
    graphs[0]?.breakOff();
    flush();
    await openOn(null);
    assert.deepEqual(
      events.map(({ kind }) => kind),
      [AudioEventKind.STARTED, AudioEventKind.BROKEN, AudioEventKind.STARTED]
    );
  });
});
