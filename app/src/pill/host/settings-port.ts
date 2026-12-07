import type { EngineKind, GoogleAccount, GoogleWay } from "@gemini-live/protocol/view";

import type { Settings } from "@/core/settings/settings-file.ts";
import { apiKey, saveSettings, setApiKey } from "@/core/settings/settings.ts";
import { checkApiKey } from "@/live/api/check-api-key.ts";
import type { SettingsPort } from "@/pill/ports.ts";

// The pill's view of the loaded settings: reads the live object, saves after each change
export function createSettingsPort({ settings, log }: { settings: Settings; log: (message: string) => void }) {
  function change(changes: Partial<Settings>) {
    Object.assign(settings, changes);
    return saveSettings(settings);
  }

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
    setGoogleWay: (googleWay: GoogleWay) => change({ googleWay }),
    get googleAccount() {
      return settings.googleAccount;
    },
    setGoogleAccount: (googleAccount: GoogleAccount | null) => change({ googleAccount }),
    setEngine: (engine: EngineKind) => change({ engine }),
    setMicrophoneId: (microphoneId: string | null) => change({ microphoneId }),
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
    setAutoUpdate: (isOn: boolean) => change({ checkForUpdates: isOn })
  };
  return port;
}
