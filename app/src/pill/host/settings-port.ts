import type { EngineKind, GoogleAccount } from "@gemini-live/protocol/view";

import type { Settings } from "@/core/settings/settings-file.ts";
import { apiKey, saveSettings, setApiKey } from "@/core/settings/settings.ts";
import { checkApiKey } from "@/live/api/check-api-key.ts";
import type { SettingsPort } from "@/pill/ports.ts";

// The pill's view of the loaded settings: reads the live object, saves after each change
export function createSettingsPort({
  settings,
  onEngineChosen,
  log
}: {
  settings: Settings;
  // Once the choice is on the disk, as quitting waits only for what is being written by then: what goes
  // with the engine may take seconds to follow, and saves itself. It follows a choice that could not be
  // saved too.
  onEngineChosen: (engine: EngineKind) => Promise<void>;
  log: (message: string) => void;
}) {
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
    get speakerId() {
      return settings.speakerId;
    },
    get hasApiKey() {
      return apiKey(settings).length > 0;
    },
    get isAutoUpdateOn() {
      return settings.checkForUpdates;
    },
    get googleAccount() {
      return settings.googleAccount;
    },
    setGoogleAccount: (googleAccount: GoogleAccount | null) => change({ googleAccount }),
    async setEngine(engine: EngineKind) {
      try {
        await change({ engine });
      } finally {
        await onEngineChosen(engine);
      }
    },
    setMicrophoneId: (microphoneId: string | null) => change({ microphoneId }),
    setSpeakerId: (speakerId: string | null) => change({ speakerId }),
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
