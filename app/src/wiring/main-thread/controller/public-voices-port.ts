import { isPausedForRobotCheck } from "@/anonymous/robot-check-pause.ts";
import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { defaultVoiceSample } from "@/anonymous/speech/default-voice-sample.ts";
import type { VoiceSample } from "@/anonymous/speech/reply-voice.ts";
import { accountCachePathIn, cachePathIn, isOutdated, readCache } from "@/anonymous/voices/cache.ts";
import type { FetchedVoices } from "@/anonymous/voices/cached-voices.ts";
import type { PublicVoice } from "@/anonymous/voices/parse.ts";
import { loadPublicVoices } from "@/anonymous/voices/public-voices.ts";
import type { PublicVoicesDeps } from "@/anonymous/voices/public-voices.ts";
import { fileSettled, removeFile } from "@/lib/atomic-file.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { VoicesPort } from "@/pill/ports.ts";
import { sortVoices } from "@/wiring/main-thread/controller/sort-voices.ts";

/** The voice no-account Live speaks in when none is chosen. */
export const DEFAULT_VOICE = {
  name: "Default",
  description: "The voice Gemini Live speaks in by itself"
};

/** The running no-account conversation, as far as a voice's sample needs it. */
interface SamplePlayer {
  playSample: (sample: VoiceSample) => Promise<void>;
  // Stops no other: the same player also says the answers that Gemini gave in writing
  stopSample: (sample: VoiceSample) => void;
}

// The sample last played for the card, and the conversation it is heard in
interface TriedSample {
  player: SamplePlayer;
  sample: VoiceSample;
}

interface VoiceChoice {
  id: string | null;
  // A voice only the account has, for when Live is back on it
  setAside: string | null;
}

interface PublicVoicesPortDeps {
  dataDir: string;
  // The chosen voice's id, kept between starts; null for the default
  chosen: () => string | null;
  choose: (choice: VoiceChoice) => Promise<unknown>;
  // The Google account, whose list is longer; nothing is asked of it unless its list is asked for
  account: {
    isInUse: () => boolean;
    setAside: () => string | null;
    load: () => Promise<FetchedVoices>;
  };
  log: (message: string) => void;
  load?: (deps: PublicVoicesDeps) => ReturnType<typeof loadPublicVoices>;
  readSaved?: (filePath: string) => ReturnType<typeof readCache>;
  isPaused?: () => boolean;
  now?: () => number;
}

// One of the server's lists: where its last answer is saved, and how it is asked for
interface VoiceList {
  name: string;
  filePath: string;
  load: () => Promise<FetchedVoices>;
}

// What the voice card was asked to show, and the voices that came; none until they do
interface VoiceCard {
  readonly list: VoiceList;
  voices: readonly PublicVoice[];
}

/**
 * The account changed hands, and the list saved is of the one before. Whoever asks for the list from here
 * on finds it gone. Never rejects: who is signed in has changed all the same.
 */
export async function forgetAccountVoices({ dataDir, log }: Pick<PublicVoicesPortDeps, "dataDir" | "log">) {
  try {
    await removeFile(accountCachePathIn(dataDir));
  } catch (error) {
    log(`deleting the last account's voices failed: ${errorMessage(error)}`);
  }
}

/**
 * Gemini's voices, to pick from with no page: the public ones, or the account's while in use. Nothing
 * is read until the card opens. The server's last answer is saved and shown at once; the card has it
 * fetched again when it is a day old, or on request, but never during a robot-check pause. With no list
 * to be had, the default voice is the only one offered.
 */
export function createPublicVoicesPort({
  dataDir,
  chosen,
  choose,
  account,
  log,
  load = loadPublicVoices,
  readSaved = readCache,
  isPaused = isPausedForRobotCheck,
  now = Date.now
}: PublicVoicesPortDeps) {
  let player: SamplePlayer | undefined;
  let tried: TriedSample | undefined;

  function stopTried() {
    tried?.player.stopSample(tried.sample);
    tried = undefined;
  }

  const publicList: VoiceList = {
    name: "public",
    filePath: cachePathIn(dataDir),
    load: () => load({ dataDir })
  };
  const accountList: VoiceList = {
    name: "account",
    filePath: accountCachePathIn(dataDir),
    load: () => account.load()
  };

  // The server's answer, or undefined when it gave none or may not be asked
  async function fetchVoices(list: VoiceList) {
    if (isPaused()) {
      return undefined;
    }

    const { voices, failure } = await list.load();
    log(voices ? `voices: ${voices.length} fetched (${list.name})` : `voices unavailable (${list.name}): ${failure}`);
    return voices;
  }

  // The saved list at once; only the first time does the card wait for the server
  async function readVoices(list: VoiceList) {
    // Somebody who signed in just now must not be shown the list of the account before, which goes then
    await fileSettled(list.filePath);
    const saved = await readSaved(list.filePath);
    if (saved) {
      return {
        voices: saved.voices,
        isOutdated: isOutdated({
          cache: saved,
          now: now()
        })
      };
    }

    const voices = await fetchVoices(list);
    return {
      voices: voices ?? [],
      isOutdated: false
    };
  }

  // An account's list holds the public voices and more; without it the public ones are still there
  async function readOffered(list: VoiceList) {
    if (list === accountList) {
      const read = await readVoices(accountList);
      if (read.voices.length > 0) {
        return read;
      }
    }

    return readVoices(publicList);
  }

  // The card as last asked for. Each asking is a new object that its answer fills, so an answer that comes
  // late never lands on the card after it
  let card: VoiceCard = {
    list: publicList,
    voices: []
  };

  function choicesOf(offered: readonly PublicVoice[]) {
    const current = offered.find(({ id }) => id === chosen());
    const voices = offered.map(({ label, description }) => ({
      name: label,
      description
    }));
    return {
      voices: [DEFAULT_VOICE, ...sortVoices(voices)],
      current: current?.label ?? DEFAULT_VOICE.name
    };
  }

  // The voice of that name on the card; undefined for the default, which is on no list
  function voiceNamed(name: string) {
    const isDefault = name === DEFAULT_VOICE.name;
    if (isDefault) {
      return undefined;
    }

    const voice = card.voices.find(({ label }) => label === name);
    if (!voice) {
      throw new Error(`There is no voice named ${name}`);
    }

    return voice;
  }

  function sampleOf(name: string) {
    const voice = voiceNamed(name);
    return voice
      ? {
          text: `Hi, I'm ${voice.label}. This is how I sound.`,
          voice: voice.id
        }
      : { mp3: defaultVoiceSample() };
  }

  const port: VoicesPort = {
    async list({ isOnAccount }) {
      const asked: VoiceCard = {
        list: isOnAccount ? accountList : publicList,
        voices: []
      };
      card = asked;
      const offered = await readOffered(asked.list);
      asked.voices = offered.voices;
      return {
        choices: choicesOf(offered.voices),
        isOutdated: offered.isOutdated
      };
    },
    async refetch() {
      const asked = card;
      const voices = await fetchVoices(asked.list);
      if (!voices) {
        throw new Error("Can't refresh the voices right now");
      }

      asked.voices = voices;
      const isOvertaken = card !== asked;
      return isOvertaken ? undefined : choicesOf(voices);
    },
    async preview(name) {
      const sample = sampleOf(name);
      if (!player) {
        throw new Error("Start Gemini Live to hear a voice");
      }

      tried = {
        player,
        sample
      };
      try {
        await player.playSample(sample);
      } catch (error) {
        log(`voice sample failed: ${errorMessage(error)}`);
        // The conversation it would be heard in is over, and keeping a voice starts the next
        const hasStopped = error instanceof AnonymousError && error.failure === AnonymousFailure.SESSION_CLOSED;
        const problem = hasStopped
          ? "Gemini Live has stopped. Confirm a voice to start it again"
          : "That voice can't be played right now";
        throw new Error(problem, { cause: error });
      }
    },
    // Leaving the card, either way, ends the sample still playing
    async use(name) {
      stopTried();
      await choose({
        id: voiceNamed(name)?.id ?? null,
        setAside: null
      });
    },
    close() {
      stopTried();
      return Promise.resolve();
    }
  };

  function playThrough(next: SamplePlayer) {
    player = next;
  }

  return {
    port,
    /** The conversation samples are heard in from now on. */
    playThrough,
    /**
     * Another engine was chosen. Off the account, a voice only the account has is set aside for the
     * default; back on it, that voice returns, unless another was chosen meanwhile.
     */
    async followEngine() {
      const setAside = account.setAside();
      if (account.isInUse()) {
        if (setAside !== null) {
          await choose({
            id: setAside,
            setAside: null
          });
        }

        return;
      }

      const id = chosen();
      const { voices } = id === null ? { voices: [] } : await readVoices(publicList);
      const isAccountOnly = voices.length > 0 && voices.every(voice => voice.id !== id);
      // While the list was read, Live went back on the account or another voice was chosen: that one stays
      const isOvertaken = account.isInUse() || chosen() !== id;
      const isSetAside = isAccountOnly && !isOvertaken;
      if (isSetAside) {
        await choose({
          id: null,
          setAside: id
        });
      }
    }
  };
}

export type PublicVoices = ReturnType<typeof createPublicVoicesPort>;
