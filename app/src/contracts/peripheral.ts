// The kinds of device that come and go while the app runs: plugged in, unplugged, enabled, disabled
export const PeripheralKind = {
  MICROPHONE: "microphone",
  SPEAKER: "speaker",
  CAMERA: "camera"
} as const;
export type PeripheralKind = (typeof PeripheralKind)[keyof typeof PeripheralKind];

// The two a conversation hears and speaks through
export type AudioDeviceKind = typeof PeripheralKind.MICROPHONE | typeof PeripheralKind.SPEAKER;
