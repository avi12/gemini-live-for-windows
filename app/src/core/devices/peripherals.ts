import { deviceChanges, DeviceClass } from "winui-svelte/devices/enumeration";

import { PeripheralKind } from "@/contracts/peripheral.ts";

// Each kind by the device class WinRT lists it under
export const DEVICE_CLASS_OF = {
  [PeripheralKind.MICROPHONE]: DeviceClass.AudioCapture,
  [PeripheralKind.SPEAKER]: DeviceClass.AudioRender,
  [PeripheralKind.CAMERA]: DeviceClass.VideoCapture
} as const satisfies Record<PeripheralKind, DeviceClass>;

/**
 * Calls `listener` with the kind of device each time a microphone, speaker or camera is plugged in,
 * unplugged, enabled or disabled, through WinRT device watchers (once more when each first listing is
 * done). Runs on a thread with a WinRT apartment; the returned function stops watching.
 */
export function watchPeripherals(listener: (kind: PeripheralKind) => void) {
  const stops = Object.values(PeripheralKind).map(kind =>
    deviceChanges({ deviceClass: DEVICE_CLASS_OF[kind] })(() => listener(kind))
  );
  return () => {
    for (const stop of stops) {
      stop();
    }
  };
}
