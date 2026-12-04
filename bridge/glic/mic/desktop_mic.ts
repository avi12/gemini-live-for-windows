// Mic: keep AEC, add auto-gain + voice isolation so barge-in works over desktop speakers. Each
// capture goes through a gate the pill's mute button closes (see mic_gate.ts).
import { z } from "@gemini-live/protocol/zod";

import type { Microphone } from "@/glic/glic_protocol";
import { withMethods } from "@/shared/handover";
import type { Installation } from "@/shared/installation";

import { gateMicrophone, type MicGate } from "./mic_gate";

/** What the mic hands a newer bridge: the gates on the captures Glic holds, the mute and the pick. */
export const micHandoverSchema = z.object({
  gates: z.array(withMethods<MicGate>(["setOpen"])),
  isMuted: z.boolean(),
  micId: z.string().nullable()
});
type MicHandover = z.infer<typeof micHandoverSchema>;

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
  setMuted(muted: boolean): void;
  /** A running session holds its stream, so a new pick reopens the mic. */
  setMic(id: string | null): void;
  /** Real microphones only, without Chromium's default-device aliases. */
  listMics(): Promise<Microphone[]>;
  /** What a newer bridge carries on with. */
  handOver(): MicHandover;
}

/** Which device "default" currently names, or '' if unknown. */
async function defaultMicLabel() {
  const devices = await navigator.mediaDevices.enumerateDevices();
  return devices.find(device => device.kind === "audioinput" && device.deviceId === MicAlias.DEFAULT)?.label ?? "";
}

/**
 * Takes over Glic's microphone: getUserMedia gets our processing, the app's mic pick and a mute
 * gate. `reopen` restarts a running Live so it reopens the microphone.
 */
export function installDesktopMic({
  installation,
  reopen,
  handover
}: {
  installation: Installation;
  reopen: () => void;
  handover: MicHandover | undefined;
}) {
  const micGates = new Set<MicGate>(handover?.gates);
  let isMuted = handover?.isMuted ?? false;
  /** The microphone picked in the app's menu (null = Windows' default), applied to every capture. */
  let micId: string | null = handover?.micId ?? null;

  /** Rewrites Glic's getUserMedia constraints: audio gets our processing and mic pick, video never goes through. */
  function withDesktopConstraints(constraints?: MediaStreamConstraints) {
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
      ...(micId
        ? {
            deviceId: {
              ideal: micId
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
        const stream = await getUserMedia(withDesktopConstraints(constraints));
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
        gate.setOpen(!isMuted);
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

        if (!micId) {
          reopen();
        }
      }
    });
  } catch {
    // No device events: a new default applies at the next start.
  }

  return {
    setMuted(value) {
      isMuted = value;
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
      if (next === micId) {
        return;
      }

      micId = next;
      reopen();
    },
    async listMics() {
      const devices = await navigator.mediaDevices.enumerateDevices();
      return devices
        .filter(device => device.kind === "audioinput" && device.deviceId && !MIC_ALIAS_IDS.has(device.deviceId))
        .map(device => ({
          id: device.deviceId,
          label: device.label || "Microphone"
        }));
    },
    handOver: () => ({
      gates: [...micGates],
      isMuted,
      micId
    })
  } satisfies DesktopMic;
}
