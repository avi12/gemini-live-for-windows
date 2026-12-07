import { DeviceAccessStatus, DeviceClass, getDeviceAccess } from "winui-svelte/devices/enumeration";

import { queryRegistry } from "@/lib/windows/windows-commands.ts";

// Windows' camera privacy page, where the app's camera access is turned back on
export const CAMERA_SETTINGS_URI = "ms-settings:privacy-webcam";

// Where Windows records each app's camera use, the record behind Settings' "recent activity": an app
// using the camera now has started and not yet stopped (its stop time is 0)
const CAMERA_USE_KEY = String.raw`HKCU\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\webcam`;
const STOP_VALUE = "LastUsedTimeStop";
const KEY_LINE = /^HKEY_/u;
const STOPPED_LINE = /LastUsedTimeStop\s+REG_QWORD\s+0x(?<stop>[\da-f]+)/iu;
const NOT_STOPPED = "0";
// A desktop app's key is its path with # for \; a Store app's is Publisher.Name_hash
const PATH_SEPARATOR = "#";
const PACKAGE_HASH_SEPARATOR = "_";
const PACKAGE_PUBLISHER_SEPARATOR = ".";
const EXECUTABLE_EXTENSION = /\.exe$/iu;
// The app's own package, which is never the one in the way
const OWN_PACKAGE = "Avi.GeminiLiveForWindows";

/** True when Windows will not let the app use the camera: the user declined, or it is off for all apps. */
export function isCameraAccessDenied() {
  const { status } = getDeviceAccess(DeviceClass.VideoCapture);
  return status === DeviceAccessStatus.deniedByUser || status === DeviceAccessStatus.deniedBySystem;
}

// "C:#Program Files#AutoDarkMode#AutoDarkModeSvc.exe" → AutoDarkModeSvc; "Microsoft.WindowsCamera_8wek…" → WindowsCamera
function appNameOf(keyLeaf: string) {
  const isDesktopApp = keyLeaf.includes(PATH_SEPARATOR);
  if (isDesktopApp) {
    return (keyLeaf.split(PATH_SEPARATOR).at(-1) ?? keyLeaf).replace(EXECUTABLE_EXTENSION, "");
  }

  const packageName = keyLeaf.split(PACKAGE_HASH_SEPARATOR)[0] ?? keyLeaf;
  return packageName.split(PACKAGE_PUBLISHER_SEPARATOR).at(-1) ?? packageName;
}

/** The apps the record shows using the camera now, by name; parsed from `reg query` output. */
export function cameraUsersIn(regOutput: string) {
  const users: string[] = [];
  let keyLeaf = "";
  for (const line of regOutput.split(/\r?\n/u)) {
    if (KEY_LINE.test(line)) {
      keyLeaf = line.trim().split("\\").at(-1) ?? "";
      continue;
    }

    const stop = STOPPED_LINE.exec(line)?.groups?.["stop"];
    const isUsingNow = stop === NOT_STOPPED && !keyLeaf.startsWith(OWN_PACKAGE);
    if (isUsingNow) {
      users.push(appNameOf(keyLeaf));
    }
  }

  return users;
}

/** The apps using the camera now, as far as Windows' record tells; empty when it tells nothing. */
export async function cameraUsersNow() {
  return cameraUsersIn(await queryRegistry([CAMERA_USE_KEY, "/s", "/v", STOP_VALUE]));
}
