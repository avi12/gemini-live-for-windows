// Mic: keep AEC, add auto-gain + voice isolation so barge-in works over desktop speakers. Each
// capture goes through a gate the pill's mute button closes (see mic_gate.ts).
import { z } from "@gemini-live/protocol/zod";

import { GlicPart } from "@/glic/glic_parts";
import type { Microphone } from "@/glic/glic_protocol";
import type { Installation } from "@/shared/installation";
import { guardedPart, type TakePart } from "@/shared/page_script";

import { gateMicrophone, type MicGate, micGateSchema } from "./mic_gate";
import { isVirtualInput } from "./virtual_inputs";

/** The mic's part, kept across a hot swap: the gates on the captures Glic holds, the mute and the pick. */
const micPart = guardedPart({
  schema: z.object({
    gates: z.set(micGateSchema),
    isMuted: z.boolean(),
    // The microphone picked in the app's menu (null = Windows' default), applied to every capture
    micId: z.string().nullable()
  }),
  create: () => ({
    gates: new Set<MicGate>(),
    isMuted: false,
    micId: null
  })
});

/** Aliases Chromium adds for Windows' default devices. */
enum MicAlias {
  DEFAULT = "default",
  COMMUNICATIONS = "communications"
}

const MIC_ALIAS_IDS = new Set<string>(Object.values(MicAlias));

/** voiceIsolation is Chromium-only and not in the DOM typings. */
interface DesktopAudioConstraints extends MediaTrackConstraints {
  voiceIsolation?: boolean;
}

interface DesktopMic {
  /** The loudest RMS the microphone has now through its gates, 0 to 1. */
  rms(): number;
  setMuted(muted: boolean): void;
  /** A running session holds its stream, so a new pick reopens the mic. */
  setMic(id: string | null): void;
  /** Real microphones only, without Chromium's default-device aliases. */
  listMics(): Promise<Microphone[]>;
}

/** Which device "default" currently names, or '' if unknown. */
async function defaultMicLabel() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.find(device => device.kind === "audioinput" && device.deviceId === MicAlias.DEFAULT)?.label ?? "";
}

/**
 * The first real microphone's id, so auto-pick (no mic chosen) never lands on a virtual/loopback
 * device that would feed desktop audio to Gemini. Null when every input is virtual: fall back to the
 * default rather than fail Live.
 */
async function firstRealMicId() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  const real = devices.find(
    device =>
      device.kind === "audioinput" &&
      device.deviceId &&
      !MIC_ALIAS_IDS.has(device.deviceId) &&
      !isVirtualInput(device.label)
  );
  return real?.deviceId ?? null;
}

/**
 * Takes over Glic's microphone: getUserMedia gets our processing, the app's mic pick and a mute
 * gate. `reopen` restarts a running Live so it reopens the microphone.
 */
export function installDesktopMic({
  installation,
  reopen,
  part
}: {
  installation: Installation;
  reopen: () => void;
  part: TakePart;
}) {
  const state = part(GlicPart.MIC, micPart);
  const micGates = state.gates;

  /**
   * Rewrites Glic's getUserMedia constraints: audio gets our processing and the resolved mic,
   * video never goes through. `deviceId` is the explicit pick, or the auto-picked real mic, or
   * null to open Windows' default.
   */
  function withDesktopConstraints({
    constraints,
    deviceId
  }: {
    constraints?: MediaStreamConstraints;
    deviceId: string | null;
  }) {
    if (!constraints) {
      return constraints;
    }

    // Glic's camera-share mode asks for video, which pops a Windows camera prompt. We only share
    // the screen (frames from C#), so the camera is never opened.
    const { video, ...rest } = constraints;
    if (video && !rest.audio) {
      throw new DOMException("Camera is not shared on desktop", "NotAllowedError");
    }

    if (!rest.audio) {
      return rest;
    }

    const requested = rest.audio === true ? {} : rest.audio;
    const audio: DesktopAudioConstraints = {
      ...requested,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
      voiceIsolation: true,
      // ideal, not exact: an unplugged pick falls back to the default instead of failing Live.
      ...(deviceId
        ? {
            deviceId: {
              ideal: deviceId
            }
          }
        : {})
    };
    return {
      ...rest,
      audio
    };
  }

  try {
    const media = navigator.mediaDevices;
    const getUserMedia = media.getUserMedia.bind(media);
    installation.replace({
      target: media,
      key: "getUserMedia",
      async value(constraints) {
        // No explicit pick: resolve the first real mic so Live never auto-opens a virtual/loopback
        // device (which records desktop audio). This covers the devicechange reopen too, since that
        // re-enters here. null keeps the explicit pick / default behaviour.
        const deviceId = state.micId ?? (await firstRealMicId().catch(() => null));
        const stream = await getUserMedia(
          withDesktopConstraints({
            constraints,
            deviceId
          })
        );
        if (stream.getAudioTracks().length === 0) {
          return stream;
        }

        // A microphone that ends by itself (unplugged, a driver reset, sleep) leaves the gated
        // stream live and carrying only comfort noise, so Live never notices: reopen it. Stopping a
        // track ourselves fires no "ended".
        for (const track of stream.getAudioTracks()) {
          installation.listen<Event>({
            target: track,
            type: "ended",
            listener: reopen
          });
        }

        const gate = await gateMicrophone(stream);
        gate.setOpen(!state.isMuted);
        micGates.add(gate);
        return gate.stream;
      }
    });
  } catch {
    // Frozen mediaDevices: Glic captures with its own constraints.
  }

  // A stream opened on "default" stays on the device that was default then, so when Windows' default
  // input changes (and no mic is picked in the menu) reopen it on the new one.
  try {
    let followedDefault = "";
    defaultMicLabel().then(
      label => (followedDefault = label),
      () => {}
    );
    installation.listen<Event>({
      target: navigator.mediaDevices,
      type: "devicechange",
      async listener() {
        const label = await defaultMicLabel().catch(() => followedDefault);
        const isStale = label === followedDefault || installation.isDisposed;
        if (isStale) {
          return;
        }

        followedDefault = label;

        if (!state.micId) {
          reopen();
        }
      }
    });
  } catch {
    // No device events: a new default applies at the next start.
  }

  return {
    /** The loudest RMS the microphone has now through its gates, 0 to 1. */
    rms() {
      let loudest = 0;
      for (const gate of micGates) {
        loudest = Math.max(loudest, gate.rms?.() ?? 0);
      }

      return loudest;
    },
    setMuted(value) {
      state.isMuted = value;
      for (const gate of micGates) {
        // A capture Glic has stopped is done with: drop its gate rather than open or close it.
        const isCaptureLive = gate.stream.getAudioTracks().some(track => track.readyState === "live");
        if (!isCaptureLive) {
          micGates.delete(gate);
          continue;
        }

        gate.setOpen(!value);
      }
    },
    setMic(id) {
      const next = id || null;
      if (next === state.micId) {
        return;
      }

      state.micId = next;
      reopen();
    },
    async listMics() {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter(
          device =>
            device.kind === "audioinput" &&
            device.deviceId &&
            !MIC_ALIAS_IDS.has(device.deviceId) &&
            !isVirtualInput(device.label)
        )
        .map(device => ({
          id: device.deviceId,
          label: device.label || "Microphone"
        }));
    }
  } satisfies DesktopMic;
}
