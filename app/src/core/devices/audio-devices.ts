import { isVirtualInput } from "@gemini-live/protocol/virtual-inputs";
import { DeviceInformation } from "winui-svelte/bindings/windows/devices/enumeration/DeviceInformation";

import type { AudioDeviceKind } from "@/contracts/peripheral.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import { DEVICE_CLASS_OF } from "@/core/devices/peripherals.ts";

/**
 * The microphones or speakers Windows has on, by their Windows device id. A virtual microphone is left
 * out: it records what the PC plays, which Gemini would hear as the person. Runs on a thread with a
 * WinRT apartment.
 */
export async function listAudioDevices(kind: AudioDeviceKind) {
  const found = await DeviceInformation.findAllAsync(DEVICE_CLASS_OF[kind]);
  const isMicrophone = kind === PeripheralKind.MICROPHONE;
  return [...found]
    .filter(({ isEnabled, name }) => isEnabled && !(isMicrophone && isVirtualInput(name)))
    .map(({ id, name }) => ({
      id,
      name
    }));
}
