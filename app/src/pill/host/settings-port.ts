import type { EngineKind, GoogleAccount, GoogleWay } from "@gemini-live/protocol/view";

import type { Settings } from "@/core/settings/settings-file.ts";
import { apiKey, saveSettings, setApiKey } from "@/core/settings/settings.ts";
import { checkApiKey } from "@/live/api/check-api-key.ts";
import type { SettingsPort } from "@/pill/ports.ts";

// The pill's view of the loaded settings: reads the live object, saves after each change
export function createSettingsPort({ settings, log }: { settings: Settings; log: (message: string) => void }) {
  const port: SettingsPort = {
    get engine() {
      return settings.engine;
    },
    get microphoneId() {
      return settings.microphoneId;
    },
    get hasApiKey() {
      return apiKey(settings).length > 0;
    },
    get isAutoUpdateOn() {
      return settings.checkForUpdates;
    },
    get googleWay() {
      return settings.googleWay;
    },
    setGoogleWay(way: GoogleWay) {
      settings.googleWay = way;
      return saveSettings(settings);
    },
    get googleAccount() {
      return settings.googleAccount;
    },
    setGoogleAccount(account: GoogleAccount | null) {
      settings.googleAccount = account;
      return saveSettings(settings);
    },
    setEngine(kind: EngineKind) {
      settings.engine = kind;
      return saveSettings(settings);
    },
    setMicrophoneId(id: string | null) {
      settings.microphoneId = id;
      return saveSettings(settings);
    },
    checkApiKey(key: string) {
      return checkApiKey({
        key,
        model: settings.model,
        voice: settings.voice,
        log
      });
    },
    setApiKey(key: string) {
      return setApiKey({
        settings,
        key
      });
    },
    setAutoUpdate(isOn: boolean) {
      settings.checkForUpdates = isOn;
      return saveSettings(settings);
    }
  };
  return port;
}
