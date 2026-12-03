import { argPointer, argU32, bindFunction, Win32Type } from "@/win32/bind.ts";
import { Win32Bytes, withMemory } from "@/win32/memory.ts";

// SystemParametersInfo's "is a screen reader running" flag, which Narrator, NVDA, JAWS and the
// like set while they run
const SPI_GETSCREENREADER = 0x0046;
const UNUSED = 0;
const IS_OFF = 0;
// Windows broadcasts the flag's change (WM_SETTINGCHANGE) only to window procedures, which the
// app's pump hooks never see; reading the flag is a cheap call, so it is read this often instead
const WATCH_MILLISECONDS = 2000;

let systemParametersInfo: ReturnType<typeof bindSystemParametersInfo> | undefined;

function bindSystemParametersInfo() {
  return bindFunction({
    library: "user32.dll",
    entryPoint: "SystemParametersInfoW",
    parameters: [Win32Type.U32, Win32Type.U32, Win32Type.POINTER, Win32Type.U32],
    returns: Win32Type.BOOL32
  });
}

/** True while a screen reader tells Windows it is running. */
export function isScreenReaderOn() {
  systemParametersInfo ??= bindSystemParametersInfo();
  const read = systemParametersInfo;
  return withMemory({
    size: Win32Bytes.DWORD,
    use(memory) {
      const result = read([argU32(SPI_GETSCREENREADER), argU32(UNUSED), argPointer(memory), argU32(UNUSED)]);
      return result.number !== IS_OFF && memory.readI32(0) !== IS_OFF;
    }
  });
}

/** Calls `listener` each time a screen reader starts or stops; the returned function stops watching. */
export function watchScreenReader(listener: () => void) {
  let wasOn = isScreenReaderOn();
  const timer = setInterval(() => {
    const isOn = isScreenReaderOn();
    if (isOn === wasOn) {
      return;
    }

    wasOn = isOn;
    listener();
  }, WATCH_MILLISECONDS);
  timer.unref();
  return () => clearInterval(timer);
}
