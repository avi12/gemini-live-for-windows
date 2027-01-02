import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AnonymousError, AnonymousFailure, REPLY_BYTES_PER_MS } from "@/anonymous/session/constants.ts";
import { createMp3Decoder } from "@/anonymous/session/mp3-decoder.ts";
import { defaultVoiceSample } from "@/anonymous/speech/default-voice-sample.ts";
import type { VoiceSample } from "@/anonymous/speech/reply-voice.ts";
import { CACHE_MAX_AGE_MS, type VoiceCache } from "@/anonymous/voices/cache.ts";
import type { FetchedVoices } from "@/anonymous/voices/cached-voices.ts";
import { noop } from "@/lib/noop.ts";
import { createPublicVoicesPort, DEFAULT_VOICE } from "@/wiring/main-thread/controller/public-voices-port.ts";

const SOFT = {
  id: "soft-id",
  label: "Soft",
  description: "Gentle"
};
const BRIGHT = {
  id: "bright-id",
  label: "Bright",
  description: "Upbeat"
};
const SAVED = [SOFT, BRIGHT];
const POLARIS = {
  id: "E22",
  label: "Polaris",
  description: ""
};
const ONE_SECOND_MS = 1000;

const NOW = 1_000_000_000;

function answer(voices: FetchedVoices["voices"]) {
  return function load() {
    return Promise.resolve(voices ? { voices } : { failure: AnonymousFailure.UNREACHABLE });
  };
}

function savedFor(ageMs: number) {
  return {
    fetchedAt: NOW - ageMs,
    voices: SAVED
  };
}

function build({
  isPaused = false,
  isOnAccount = false,
  saved,
  loadAccount = answer([...SAVED, POLARIS]),
  ...overrides
}: {
  isPaused?: boolean;
  isOnAccount?: boolean;
  saved?: VoiceCache;
  loadAccount?: ReturnType<typeof answer>;
} & Partial<Omit<Parameters<typeof createPublicVoicesPort>[0], "isPaused" | "account">> = {}) {
  const calls = {
    accountLoads: 0,
    loads: 0,
    reads: 0
  };
  const state: {
    chosen: string | null;
    setAside: string | null;
    isOnAccount: boolean;
  } = {
    chosen: null,
    setAside: null,
    isOnAccount
  };
  const voices = createPublicVoicesPort({
    dataDir: "dir",
    chosen: () => state.chosen,
    choose({ id, setAside }) {
      state.chosen = id;
      state.setAside = setAside;
      return Promise.resolve();
    },
    account: {
      isInUse: () => state.isOnAccount,
      setAside: () => state.setAside,
      load() {
        calls.accountLoads += 1;
        return loadAccount();
      }
    },
    log: () => undefined,
    load() {
      calls.loads += 1;
      return answer(SAVED)();
    },
    readSaved() {
      calls.reads += 1;
      return Promise.resolve(saved);
    },
    isPaused: () => isPaused,
    now: () => NOW,
    ...overrides
  });
  return {
    ...voices,
    port: {
      ...voices.port,
      // The pill asks for the list of what Live runs on, unless a test says otherwise
      list: (options = { isOnAccount: state.isOnAccount }) => voices.port.list(options)
    },
    calls,
    state
  };
}

describe("the public voices port", () => {
  it("makes no request until the list is asked for", () => {
    const { calls } = build();
    assert.deepEqual(calls, {
      accountLoads: 0,
      loads: 0,
      reads: 0
    });
  });

  it("lists the default first and the rest by name", async () => {
    const { port } = build();
    const {
      choices: { voices, current }
    } = await port.list();
    assert.deepEqual(
      voices.map(({ name }) => name),
      [DEFAULT_VOICE.name, "Bright", "Soft"]
    );
    assert.equal(current, DEFAULT_VOICE.name);
  });

  it("only reads the saved list during a robot-check pause", async () => {
    const { port, calls } = build({
      isPaused: true,
      saved: savedFor(CACHE_MAX_AGE_MS)
    });
    await port.list();
    await assert.rejects(() => port.refetch(), /Can't refresh/);
    assert.deepEqual(calls, {
      accountLoads: 0,
      loads: 0,
      reads: 1
    });
  });

  it("shows the saved list without asking the server, and says once it is a day old", async () => {
    const recent = build({ saved: savedFor(ONE_SECOND_MS) });
    const old = build({ saved: savedFor(CACHE_MAX_AGE_MS) });
    assert.equal((await recent.port.list()).isOutdated, false);
    assert.equal((await old.port.list()).isOutdated, true);
    assert.equal(recent.calls.loads + old.calls.loads, 0);
  });

  it("asks the server again on request, whatever is saved", async () => {
    const { port } = build({
      saved: savedFor(0),
      load: answer([POLARIS])
    });
    await port.list();
    assert.deepEqual(
      (await port.refetch())?.voices.map(({ name }) => name),
      [DEFAULT_VOICE.name, POLARIS.label]
    );
  });

  it("drops an answer for the account's list once the card shows the public one", async () => {
    const { port } = build();
    await port.list({ isOnAccount: true });
    const refetching = port.refetch();
    await port.list({ isOnAccount: false });
    assert.equal(await refetching, undefined);
  });

  it("keeps the account's voices on the card when the public list asked for before comes last", async () => {
    const slow = Promise.withResolvers<FetchedVoices>();
    const { port, state } = build({ load: () => slow.promise });
    const publicAnswer = port.list({ isOnAccount: false });
    await port.list({ isOnAccount: true });
    slow.resolve({ voices: SAVED });
    await publicAnswer;
    await port.use(POLARIS.label);
    assert.equal(state.chosen, POLARIS.id);
  });

  it("refuses a voice the card does not have, rather than choosing the default", async () => {
    const { port, state } = build();
    state.chosen = SOFT.id;
    await port.list();
    await assert.rejects(async () => port.use("Nobody"), /no voice named Nobody/);
    assert.equal(state.chosen, SOFT.id);
  });

  it("leaves the voice alone when Live is back on the account, or another is chosen, by the time the list is read", async () => {
    const changes = [
      (state: ReturnType<typeof build>["state"]) => {
        state.isOnAccount = true;
        return POLARIS.id;
      },
      (state: ReturnType<typeof build>["state"]) => {
        state.chosen = SOFT.id;
        return SOFT.id;
      }
    ];
    for (const change of changes) {
      const slow = Promise.withResolvers<FetchedVoices>();
      const voices = build({ load: () => slow.promise });
      const { state } = voices;
      state.chosen = POLARIS.id;
      const following = voices.followEngine();
      const expected = change(state);
      slow.resolve({ voices: SAVED });
      await following;
      assert.equal(state.chosen, expected);
      assert.equal(state.setAside, null);
    }
  });

  it("offers only the default when the list is unavailable", async () => {
    const { port } = build({ load: answer(undefined) });
    assert.deepEqual((await port.list()).choices.voices, [DEFAULT_VOICE]);
  });

  it("lists the account's voices while Live is on it, and the public ones when they can't be had", async () => {
    const onAccount = build({ isOnAccount: true });
    assert.equal((await onAccount.port.list()).choices.voices.length, [DEFAULT_VOICE, ...SAVED, POLARIS].length);
    const failing = build({
      isOnAccount: true,
      loadAccount: answer(undefined)
    });
    assert.equal((await failing.port.list()).choices.voices.length, [DEFAULT_VOICE, ...SAVED].length);
  });

  it("leaves the account alone while Live is not on it", async () => {
    const { port, calls } = build();
    await port.list();
    assert.equal(calls.accountLoads, 0);
  });

  it("keeps a public voice off the account, and sets the account's own aside until it is back", async () => {
    const voices = build();
    const { state } = voices;
    state.chosen = SOFT.id;
    await voices.followEngine();
    assert.equal(state.chosen, SOFT.id);
    state.chosen = POLARIS.id;
    await voices.followEngine();
    assert.equal(state.chosen, null);
    state.isOnAccount = true;
    await voices.followEngine();
    assert.equal(state.chosen, POLARIS.id);
  });

  it("does not bring the account's voice back over one chosen since", async () => {
    const voices = build();
    const { port, state } = voices;
    state.chosen = POLARIS.id;
    await voices.followEngine();
    await port.list();
    await port.use("Soft");
    state.isOnAccount = true;
    await voices.followEngine();
    assert.equal(state.chosen, SOFT.id);
  });

  it("keeps the chosen voice by its id, and goes back to the default", async () => {
    const { port, state } = build();
    await port.list();
    await port.use("Soft");
    assert.equal(state.chosen, SOFT.id);
    assert.equal((await port.list()).choices.current, "Soft");
    await port.use(DEFAULT_VOICE.name);
    assert.equal(state.chosen, null);
  });

  it("plays a sample through the running conversation, and says when there is none", async () => {
    const voices = build();
    const { port } = voices;
    const samples: VoiceSample[] = [];
    const stopped: VoiceSample[] = [];
    await port.list();
    await assert.rejects(async () => port.preview("Soft"), /Start Gemini Live/);
    voices.playThrough({
      playSample(sample) {
        samples.push(sample);
        return Promise.resolve();
      },
      stopSample: sample => stopped.push(sample)
    });
    await port.preview("Soft");
    await port.preview(DEFAULT_VOICE.name);
    const [spoken, recorded] = samples;
    assert.ok(spoken && "voice" in spoken);
    assert.equal(spoken.voice, SOFT.id);
    assert.ok(recorded && "mp3" in recorded);
    await assert.rejects(async () => port.preview("Nobody"), /no voice named Nobody/);
    await port.use("Soft");
    assert.deepEqual(stopped, [recorded], "confirming a voice ends the sample played last");
    await port.preview("Soft");
    await port.close();
    await port.close();
    assert.deepEqual(stopped, [recorded, samples.at(-1)], "so does leaving the card, which has nothing else to stop");
  });

  it("says how to go on when the conversation has stopped, and only then", async () => {
    const voices = build();
    const { port } = voices;
    await port.list();
    for (const [failure, problem] of [
      [AnonymousFailure.SESSION_CLOSED, /Confirm a voice to start it again/],
      [AnonymousFailure.UNREACHABLE, /can't be played right now/]
    ] as const) {
      voices.playThrough({
        playSample: () => Promise.reject(new AnonymousError(failure)),
        stopSample: noop
      });
      await assert.rejects(async () => port.preview("Soft"), problem);
    }
  });

  it("carries a playable recording of Live's own voice for the default", async () => {
    const decoder = await createMp3Decoder();
    const pcm16 = decoder.decode(defaultVoiceSample());
    decoder.free();
    assert.ok(pcm16.length > REPLY_BYTES_PER_MS * ONE_SECOND_MS);
    assert.ok(pcm16.some(byte => byte !== 0));
  });
});
