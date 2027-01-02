import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { type LiveEvent, LiveEventKind } from "@/contracts/live-engine.ts";
import { noop } from "@/lib/noop.ts";
import { createApiKeyEngine } from "@/live/engine/api-key-engine.ts";
import { SOUND_LOST_REASON } from "@/live/engine/sound/sound.ts";
import { createFakeNetwork, createFakeScreen, TEST_KEY, TEST_MONITOR } from "@/live/fakes.ts";
import type { Clock } from "@/media/clock.ts";

import { createAudioDuplex } from "./audio-duplex.ts";
import type { AudioDevices } from "./audio-duplex.ts";
import { AudioEventKind } from "./audio-protocol.ts";
import type { AudioCommand, AudioEvent } from "./audio-protocol.ts";
import type { SessionGraph } from "./session/audio-session.ts";
import { serveAudio } from "./worker/audio-worker-host.ts";

// A conversation's sound the whole way, but for Windows itself and the worker's thread: the engine, the main
// thread's end, and what the worker does, over graphs that say whether their microphone is open.

const GRAPH_RATE = 48_000;
// What a tick hears: one chunk as Gemini takes them, 40 ms
const TICK_MILLISECONDS = 40;
const TICK_SAMPLES = 1920;
const QUANTUM_SAMPLES = 480;
const LOUD = 0.8;
// More than any answer between the two ends takes
const ROUNDS_TO_SETTLE = 12;
const REFUSED = "Speaker: not found";

function createGraph({ isStartable }: { isStartable: boolean }) {
  const state = {
    isOpen: true,
    isUnplugged: false
  };
  const graph: SessionGraph = {
    sampleRate: GRAPH_RATE,
    channels: 1,
    quantumSamples: QUANTUM_SAMPLES,
    micSource: {
      read() {
        if (state.isUnplugged) {
          throw new Error("The headset was unplugged");
        }

        return new Float32Array(TICK_SAMPLES).fill(LOUD);
      }
    },
    speakerSink: {
      queuedSamples: GRAPH_RATE,
      write: noop,
      discard: noop
    },
    start() {
      if (!isStartable) {
        throw new Error("The headset was unplugged");
      }
    },
    close() {
      state.isOpen = false;
    }
  };
  return {
    graph,
    state
  };
}

function setup() {
  const graphs: ReturnType<typeof createGraph>[] = [];
  const openings: PromiseWithResolvers<{ isStartable: boolean }>[] = [];
  const ticks = new Set<() => void>();
  // What left the worker, before the main thread has its own say about a mute
  const recorded: Uint8Array[] = [];
  let time = 0;
  const clock: Clock = {
    now: () => time,
    setInterval(tick) {
      ticks.add(tick);
      return () => ticks.delete(tick);
    }
  };

  // Each way is as a message port is: later, and in order
  let toWorker: (command: AudioCommand) => void = noop;
  let toMain: (event: AudioEvent) => void = noop;
  serveAudio({
    port: {
      postMessage(event) {
        if (event.kind === AudioEventKind.MIC_CHUNK) {
          recorded.push(event.pcm16.slice());
        }

        setImmediate(() => toMain(event));
      },
      on(_event, listener) {
        toWorker = listener;
      }
    },
    clock,
    async openGraph() {
      const opening = Promise.withResolvers<{ isStartable: boolean }>();
      openings.push(opening);
      const made = createGraph(await opening.promise);
      graphs.push(made);
      return made.graph;
    }
  });

  const chosen: {
    -readonly [Key in keyof AudioDevices]: AudioDevices[Key];
  } = {
    microphoneId: "headset",
    speakerId: null
  };
  const duplex = createAudioDuplex({
    link: {
      post: command => setImmediate(() => toWorker(command)),
      onMessage(listener) {
        toMain = listener;
      },
      terminate: () => Promise.resolve()
    },
    devices: () => chosen
  });
  const network = createFakeNetwork();
  const engine = createApiKeyEngine({
    config: {
      apiKey: () => TEST_KEY,
      model: "m",
      voice: "Kore"
    },
    monitor: TEST_MONITOR,
    audio: duplex,
    screen: createFakeScreen([Uint8Array.of(1)]).source,
    log: noop,
    connect: network.connect
  });
  const events: LiveEvent[] = [];
  engine.onEvent(event => events.push(event));

  async function settle() {
    for (let iRound = 0; iRound < ROUNDS_TO_SETTLE; iRound++) {
      await new Promise(setImmediate);
    }
  }

  async function answerOpening({ isStartable = true }: { isStartable?: boolean } = {}) {
    openings.at(-1)?.resolve({ isStartable });
    await settle();
  }

  async function tick() {
    time += TICK_MILLISECONDS;
    for (const poll of ticks) {
      poll();
    }
    await settle();
  }

  return {
    engine,
    duplex,
    recorded,
    settle,
    answerOpening,
    tick,
    async refuseOpening() {
      openings.at(-1)?.reject(new Error(REFUSED));
      await settle();
    },
    // The first microphone asked for, which Windows has not answered about yet
    async startOpening() {
      void engine.start().catch(noop);
      await settle();
    },
    async unplug() {
      const last = graphs.at(-1);
      assert.ok(last);
      last.state.isUnplugged = true;
      await tick();
    },
    async choose(microphoneId: string) {
      chosen.microphoneId = microphoneId;
      void duplex.followDevices().catch(noop);
      await settle();
    },
    get openings() {
      return openings.length;
    },
    get openMicrophones() {
      return graphs.filter(({ state }) => state.isOpen).length;
    },
    // What Gemini was sent of the microphone
    get sent() {
      return network.sockets.flatMap(({ sent }) =>
        sent.flatMap(message => {
          const audio = "realtimeInput" in message ? message.realtimeInput.audio : undefined;
          return audio ? [Buffer.from(audio.data, "base64")] : [];
        })
      );
    },
    get endings() {
      return events.flatMap(event => (event.kind === LiveEventKind.ENDED ? [event.reason] : []));
    }
  };
}

type Conversation = ReturnType<typeof setup>;

async function running() {
  const live = setup();
  await live.startOpening();
  await live.answerOpening();
  await live.tick();
  assert.equal(live.openMicrophones, 1);
  assert.ok(live.sent.length > 0);
  return live;
}

const ENDINGS: {
  name: string;
  reach: () => Promise<Conversation>;
}[] = [
  {
    name: "while it runs",
    reach: running
  },
  {
    name: "while the first microphone opens",
    async reach() {
      const live = setup();
      await live.startOpening();
      return live;
    }
  },
  {
    name: "after the first microphone would not start",
    async reach() {
      const live = setup();
      await live.startOpening();
      await live.answerOpening({ isStartable: false });
      return live;
    }
  },
  {
    name: "while another microphone opens",
    async reach() {
      const live = await running();
      await live.choose("desk");
      return live;
    }
  },
  {
    name: "after another microphone took over",
    async reach() {
      const live = await running();
      await live.choose("desk");
      await live.answerOpening();
      return live;
    }
  },
  {
    name: "while it opens again after it broke off",
    async reach() {
      const live = await running();
      await live.unplug();
      assert.equal(live.openings, 2);
      return live;
    }
  },
  {
    name: "after it opened again",
    async reach() {
      const live = await running();
      await live.unplug();
      await live.answerOpening();
      await live.tick();
      assert.equal(live.openMicrophones, 1);
      return live;
    }
  },
  {
    name: "after it would not open again",
    async reach() {
      const live = await running();
      await live.unplug();
      await live.refuseOpening();
      return live;
    }
  },
  {
    name: "while another opens and its own broke off meanwhile",
    async reach() {
      const live = await running();
      await live.choose("desk");
      await live.unplug();
      return live;
    }
  },
  {
    name: "while the sound opens again because another, chosen before it broke off, would not",
    async reach() {
      const live = await running();
      await live.choose("desk");
      await live.unplug();
      await live.refuseOpening();
      assert.equal(live.openings, 3);
      return live;
    }
  }
];

describe("the microphone after the conversation ended", () => {
  for (const { name, reach } of ENDINGS) {
    it(`is closed, and stays closed, when it ended ${name}`, async () => {
      const live = await reach();
      await live.engine.dispose();
      await live.settle();
      // Windows cannot be stopped while it opens one: it comes now, and is closed unheard
      await live.answerOpening();
      assert.equal(live.openMicrophones, 0);

      const { openings, sent } = live;
      await live.choose("another");
      await live.tick();
      assert.equal(live.openings, openings);
      assert.equal(live.sent.length, sent.length);
      assert.equal(live.openMicrophones, 0);
    });
  }
});

describe("a microphone that breaks off", () => {
  it("is closed at once, and opened again by itself", async () => {
    const live = await running();
    await live.unplug();
    assert.equal(live.openMicrophones, 0);

    await live.answerOpening();
    const { length } = live.sent;
    await live.tick();
    assert.equal(live.openMicrophones, 1);
    assert.ok(live.sent.length > length);
    assert.deepEqual(live.endings, []);
    await live.engine.dispose();
  });

  it("ends the conversation in plain words when it will not open again, with nothing left open", async () => {
    const live = await running();
    await live.unplug();
    await live.refuseOpening();
    assert.deepEqual(live.endings, [SOUND_LOST_REASON]);
    assert.equal(live.openMicrophones, 0);
    await live.engine.dispose();
  });

  it("ends the conversation when it breaks off again before anything is heard", async () => {
    const live = await running();
    await live.unplug();
    await live.answerOpening();
    await live.unplug();
    assert.deepEqual(live.endings, [SOUND_LOST_REASON]);
    assert.equal(live.openings, 2);
    assert.equal(live.openMicrophones, 0);
    await live.engine.dispose();
  });

  it("does not end the conversation when another one, chosen meanwhile, opens", async () => {
    const live = await running();
    await live.choose("desk");
    await live.unplug();
    await live.answerOpening();
    await live.tick();
    assert.equal(live.openings, 2);
    assert.equal(live.openMicrophones, 1);
    assert.deepEqual(live.endings, []);
    await live.engine.dispose();
  });
});

const MUTES: {
  name: string;
  mute: (live: Conversation) => Promise<void>;
}[] = [
  {
    name: "muted before it breaks off",
    async mute(live) {
      live.engine.isMuted = true;
      await live.unplug();
      await live.answerOpening();
    }
  },
  {
    name: "muted while it opens again",
    async mute(live) {
      await live.unplug();
      live.engine.isMuted = true;
      await live.answerOpening();
    }
  },
  {
    name: "muted in the moment it has opened again",
    async mute(live) {
      await live.unplug();
      const opened = live.answerOpening();
      live.engine.isMuted = true;
      await opened;
    }
  },
  {
    name: "muted before another is chosen",
    async mute(live) {
      live.engine.isMuted = true;
      await live.choose("desk");
      await live.answerOpening();
    }
  },
  {
    name: "muted while another opens",
    async mute(live) {
      await live.choose("desk");
      live.engine.isMuted = true;
      await live.answerOpening();
    }
  }
];

describe("a muted microphone", () => {
  for (const { name, mute } of MUTES) {
    it(`stays muted when it was ${name}`, async () => {
      const live = await running();
      const { length } = live.sent;
      await mute(live);
      const before = live.recorded.length;
      await live.tick();
      await live.tick();
      for (const chunks of [live.sent.slice(length), live.recorded.slice(before)]) {
        assert.ok(chunks.length > 0);
        assert.ok(chunks.every(chunk => chunk.every(byte => byte === 0)));
      }
      assert.equal(live.engine.isMuted, true);
      await live.engine.dispose();
    });
  }
});
