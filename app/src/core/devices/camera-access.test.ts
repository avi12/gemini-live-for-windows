import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { cameraUsersIn } from "./camera-access.ts";

const ROOT = String.raw`HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\CapabilityAccessManager\ConsentStore\webcam`;

describe("the apps using the camera", () => {
  it("names the desktop and Store apps that started and have not stopped, never this app", () => {
    const output = [
      String.raw`${ROOT}\NonPackaged\C:#Program Files#AutoDarkMode#AutoDarkModeSvc.exe`,
      "    LastUsedTimeStop    REG_QWORD    0x0",
      "",
      String.raw`${ROOT}\NonPackaged\C:#Users#Avi#AppData#Roaming#Zoom#bin#Zoom.exe`,
      "    LastUsedTimeStop    REG_QWORD    0x1dc5a3b2c4d5e6f",
      "",
      String.raw`${ROOT}\Microsoft.WindowsCamera_8wekyb3d8bbwe`,
      "    LastUsedTimeStop    REG_QWORD    0x0",
      "",
      String.raw`${ROOT}\Avi.GeminiLiveForWindows_4t879w8mze9yt`,
      "    LastUsedTimeStop    REG_QWORD    0x0"
    ].join("\r\n");
    assert.deepEqual(cameraUsersIn(output), ["AutoDarkModeSvc", "WindowsCamera"]);
  });

  it("is empty when nothing is using it", () => {
    assert.deepEqual(cameraUsersIn(""), []);
  });
});
