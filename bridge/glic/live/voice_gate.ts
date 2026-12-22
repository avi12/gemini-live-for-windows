// Gemini's voice plays through the page's Web Audio graph into a context's speakers. The gate puts a
// gain node in front of the speakers of every context Glic wires to them, so the app can silence one
// reply it knows is wrong (Gemini refusing the lights the app has just switched) while the Live
// session, its microphone and its captions carry on untouched.
import { z } from "@gemini-live/protocol/zod";

import { GlicPart } from "@/glic/glic_parts";
import { tapLevel } from "@/glic/live/level_meter";
import type { Installation } from "@/shared/installation";
import { guardedPart, type TakePart } from "@/shared/page_script";

/** Gain levels of the gate. */
const Level = {
  OPEN: 1,
  SHUT: 0
} as const;

/** A short fade, so cutting the voice mid-word does not click. */
const FADE_SECONDS = 0.015;

/** The longest the voice stays hushed should the app never restore it (gone, or the message lost). */
const MAX_HUSH_MS = 20_000;

/** The gate's part, kept across a hot swap: the gain in front of each context's speakers, and the hush. */
const voicePart = guardedPart({
  schema: z.object({
    gains: z.instanceof(WeakMap<BaseAudioContext, GainNode>),
    // A WeakMap cannot be walked, so the gains made are also kept here, weakly, to hush them all
    made: z.instanceof(Set<WeakRef<GainNode>>),
    isHushed: z.boolean(),
    // What reads the loudness of each context's speakers, in front of the gate (the voice as spoken)
    readers: z.instanceof(Set<() => number>)
  }),
  create: () => ({
    gains: new WeakMap<BaseAudioContext, GainNode>(),
    made: new Set<WeakRef<GainNode>>(),
    isHushed: false,
    readers: new Set<() => number>()
  })
});

type ConnectRest = [output?: number, input?: number];

/** AudioNode's connect and disconnect as plain function properties, so they can be kept and called. */
interface PatchableNode {
  connect: (this: AudioNode, target: AudioNode, ...rest: ConnectRest) => AudioNode;
  disconnect: (this: AudioNode, target?: AudioNode, ...rest: ConnectRest) => void;
}

/** Routes every connection to a context's speakers through a gain the app can shut. */
export function gateVoice({ installation, part }: { installation: Installation; part: TakePart }) {
  const state = part(GlicPart.VOICE, voicePart);
  const { gains, made, readers } = state;
  let reopenTimer: ReturnType<typeof setTimeout> | undefined;

  const nodePrototype: PatchableNode = AudioNode.prototype;
  const { connect, disconnect } = nodePrototype;

  function levelOf(isHushed: boolean) {
    return isHushed ? Level.SHUT : Level.OPEN;
  }

  /** The gain in front of a context's speakers, made and wired on first use. */
  function gainFor(speakers: AudioDestinationNode) {
    const { context } = speakers;
    const known = gains.get(context);
    if (known) {
      return known;
    }

    const gain = context.createGain();
    gain.gain.value = levelOf(state.isHushed);
    connect.call(gain, speakers);
    gains.set(context, gain);
    readers.add(
      tapLevel({
        context,
        source: gain,
        connect: (from, to) => connect.call(from, to)
      })
    );
    made.add(new WeakRef(gain));
    return gain;
  }

  installation.replace({
    target: nodePrototype,
    key: "connect",
    value(this: AudioNode, target: AudioNode, ...rest: ConnectRest) {
      const isSpeakers = target instanceof AudioDestinationNode;
      if (!isSpeakers) {
        return connect.call(this, target, ...rest);
      }

      connect.call(this, gainFor(target), ...rest);
      return target;
    }
  });
  installation.replace({
    target: nodePrototype,
    key: "disconnect",
    value(this: AudioNode, target?: AudioNode, ...rest: ConnectRest) {
      const isSpeakers = target instanceof AudioDestinationNode;
      if (!isSpeakers) {
        disconnect.call(this, target, ...rest);
        return;
      }

      disconnect.call(this, gainFor(target), ...rest);
    }
  });

  /** Fades every gate made so far to the current level; one whose context is gone is forgotten. */
  function setHushed(isHushed: boolean) {
    clearTimeout(reopenTimer);
    state.isHushed = isHushed;
    for (const ref of made) {
      const gain = ref.deref();
      if (!gain) {
        made.delete(ref);
        continue;
      }

      gain.gain.setTargetAtTime(levelOf(isHushed), gain.context.currentTime, FADE_SECONDS);
    }

    if (isHushed) {
      reopenTimer = setTimeout(() => setHushed(false), MAX_HUSH_MS);
    }
  }

  installation.onDispose(() => clearTimeout(reopenTimer));

  /** The loudest RMS the voice has now, over every context that plays it, 0 to 1. */
  function rms() {
    let loudest = 0;
    for (const read of readers) {
      loudest = Math.max(loudest, read());
    }

    return loudest;
  }

  return {
    setHushed,
    rms
  };
}
