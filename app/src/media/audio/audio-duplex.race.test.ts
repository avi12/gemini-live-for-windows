import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";

import { noop } from "@/lib/noop.ts";

import { createAudioDuplex } from "./audio-duplex.ts";
import { AudioCommandKind, AudioEventKind } from "./audio-protocol.ts";
import type { AudioCommand, AudioEvent } from "./audio-protocol.ts";

const SPEECH = Uint8Array.of(1, 2, 1, 2);
const UNPLUGGED = "The headset was unplugged";
const NO_MODULE = "Cannot find module audio-worker.js";
const THREAD_ENDED = {
  kind: AudioEventKind.THREAD_ENDED,
  message: "The audio thread ended"
} as const;
// How long a worker that does not answer is waited for, and one that Windows has not answered either
const GRACE_MILLISECONDS = 1000;
const OPENING_MILLISECONDS = 15_000;

// As it is before the conversation asks for its sound
function created() {
  const posted: AudioCommand[] = [];
  let receive: (message: AudioEvent) => void = noop;
  let microphoneId = "headset";
  let terminated = 0;

  function choose(id: string) {
    microphoneId = id;
  }

  const duplex = createAudioDuplex({
    link: {
      post: command => posted.push(command),
      onMessage(listener) {
        receive = listener;
      },
      terminate() {
        terminated += 1;
        return Promise.resolve();
      }
    },
    devices: () => ({
      microphoneId,
      speakerId: null
    })
  });
  return {
    duplex,
    choose,
    terminations: () => terminated,
    say: (event: AudioEvent) => receive(event),
    openings: () => posted.filter(({ kind }) => kind === AudioCommandKind.START).length
  };
}

async function running() {
  const audio = created();
  const started = audio.duplex.start();
  audio.say({ kind: AudioEventKind.STARTED });
  await started;
  return audio;
}

describe("audio duplex races", () => {
  it("passes on no speech that the worker had sent before it heard of the mute", async () => {
    const { duplex, say } = await running();
    const heard: Uint8Array[] = [];
    duplex.onMicChunk(chunk => heard.push(chunk));

    duplex.isMuted = true;
    say({
      kind: AudioEventKind.MIC_CHUNK,
      pcm16: SPEECH.slice()
    });

    const isSilent = heard.every(chunk => chunk.every(byte => byte === 0));
    assert.equal(isSilent, true, "a muted microphone gives silence");
  });

  it("opens the same devices again when they are chosen after they broke off", async () => {
    const { duplex, say, openings } = await running();
    say({
      kind: AudioEventKind.BROKEN,
      message: "device removed"
    });

    const moved = duplex.followDevices();
    const asked = openings();
    say({ kind: AudioEventKind.STARTED });
    await moved;

    assert.equal(asked, 2, "the worker is asked to open the devices a second time");
  });

  it("opens again from within the news that the sound broke off", async () => {
    const { duplex, say, openings } = await running();
    const reopened: Promise<void>[] = [];
    duplex.onFailure(() => reopened.push(duplex.followDevices()));
    say({
      kind: AudioEventKind.BROKEN,
      message: UNPLUGGED
    });
    say({ kind: AudioEventKind.STARTED });
    await Promise.all(reopened);
    assert.equal(openings(), 2);
  });

  it("knows the sound is gone when it broke off while others were opening, which then would not", async () => {
    const { duplex, say, openings, choose } = await running();
    choose("desk");
    const moved = duplex.followDevices();
    say({
      kind: AudioEventKind.BROKEN,
      message: UNPLUGGED
    });
    say({
      kind: AudioEventKind.FAILED,
      message: "Microphone: not found"
    });
    await assert.rejects(moved, /Microphone: not found/);

    choose("headset");
    const back = duplex.followDevices();
    say({ kind: AudioEventKind.STARTED });
    await back;
    assert.equal(openings(), 3);
  });

  it("says that the sound is gone, and never waits for it, when the worker's thread ends", async () => {
    const { duplex, say, openings } = await running();
    const failures: string[] = [];
    duplex.onFailure(message => failures.push(message));
    say(THREAD_ENDED);
    await assert.rejects(duplex.followDevices(), /cannot open while it is gone/);
    say(THREAD_ENDED);
    assert.deepEqual(failures, [THREAD_ENDED.message]);
    assert.equal(openings(), 1);
  });

  it("tells whoever starts it why its thread ended before that, and not only that it did", async () => {
    const { duplex, say, openings } = created();
    // The worker starts with the engine, and its sound only once the connection is open
    say({
      kind: AudioEventKind.THREAD_ENDED,
      message: NO_MODULE
    });
    // An error is followed by the end it brings
    say(THREAD_ENDED);
    await assert.rejects(duplex.start(), ({ message }: Error) => message.includes(NO_MODULE));
    assert.equal(openings(), 0);
  });

  it("tells whoever waits for the devices when the worker's thread ends in the middle of it", async () => {
    const { duplex, say, choose } = await running();
    choose("desk");
    const moved = duplex.followDevices();
    say(THREAD_ENDED);
    await assert.rejects(moved, /The audio thread ended/);
  });

  it("gives Windows the time to hand over the microphone it was opening, so that the worker can close it", async () => {
    mock.timers.enable({ apis: ["setTimeout"] });
    try {
      const { duplex, choose, terminations } = await running();
      choose("desk");
      const moved = duplex.followDevices();
      duplex.dispose();
      await assert.rejects(moved, /closed while it was opening/);
      mock.timers.tick(GRACE_MILLISECONDS);
      assert.equal(terminations(), 0);
      mock.timers.tick(OPENING_MILLISECONDS);
      assert.equal(terminations(), 1);
    } finally {
      mock.timers.reset();
    }
  });
});
