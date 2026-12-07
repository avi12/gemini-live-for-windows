import type { RawDisplay } from "./monitor-structs.ts";

// Three displays as Windows reports them, for the layout and watcher tests
export const REFRESH_60_HERTZ = 60;
const NUMBER_48 = 48;
const NUMBER_1080 = 1080;
const NUMBER_1920 = 1920;

export function raw({
  name,
  left,
  top = 0,
  width = NUMBER_1920,
  height = NUMBER_1080,
  isPrimary = false,
  refreshRateHertz = REFRESH_60_HERTZ
}: {
  name: string;
  left: number;
  top?: number;
  width?: number;
  height?: number;
  isPrimary?: boolean;
  refreshRateHertz?: number;
}) {
  return {
    deviceName: name,
    isPrimary,
    left,
    top,
    right: left + width,
    bottom: top + height,
    workRight: left + width,
    workBottom: top + height - NUMBER_48,
    refreshRateHertz
  } satisfies RawDisplay;
}

export const LEFT = raw({
  name: "\\\\.\\DISPLAY14",
  left: -3840,
  top: -134,
  width: 3840,
  height: 2160
});
export const MAIN = raw({
  name: "\\\\.\\DISPLAY13",
  left: 0,
  width: 3840,
  height: 2160,
  isPrimary: true
});
export const RIGHT = raw({
  name: "\\\\.\\DISPLAY15",
  left: 3840
});
