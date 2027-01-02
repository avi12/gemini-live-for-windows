import { type AnonymousEngineDeps, createAnonymousEngine } from "@/anonymous/engine/anonymous-engine.ts";
import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";
import { EngineKind } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { AudioDeviceKind } from "@/contracts/peripheral.ts";
import { listAudioDevices } from "@/core/devices/audio-devices.ts";
import type { Settings } from "@/core/settings/settings-file.ts";
import { apiKey } from "@/core/settings/settings.ts";
import type { UpdateChecker } from "@/core/updates/update-checker.ts";
import { UpdateMessage } from "@/core/updates/update-protocol.ts";
import type { GoogleAccountSession } from "@/google/account/google-account.ts";
import { createGoogleEngine } from "@/google/engine/google-engine.ts";
import type { connectSignIn } from "@/google/remote/sign-in-link.ts";
import { createSharedView } from "@/google/shared-view.ts";
import { createGeminiAsker } from "@/google/text/ask-gemini.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { createApiKeyEngine } from "@/live/engine/api-key-engine.ts";
import type { Media } from "@/media/media.ts";
import type { AudioDevicesPort, DisplaysPort, EnginesPort, GooglePort, UpdatesPort } from "@/pill/ports.ts";
import type { PublicVoices } from "@/wiring/main-thread/controller/public-voices-port.ts";

// Every kind of conversation behind the pill's one factory. All run here, on the app's own devices, over
// plain web requests; the Google one is the direct connection with the account on it
export function createEnginesPort({
  settings,
  media,
  account,
  publicVoices,
  log
}: {
  settings: Settings;
  media: Pick<Media, "createAudioDuplex" | "screenSource" | "mediaPort">;
  account: GoogleAccountSession;
  publicVoices: Pick<PublicVoices, "playThrough">;
  log: (message: string) => void;
}) {
  const ask = createGeminiAsker(account);
  function voice() {
    return settings.publicVoice;
  }

  function createDirectLive(options: Pick<AnonymousEngineDeps, "kind" | "monitor" | "screen" | "session">) {
    const live = createAnonymousEngine({
      ...options,
      audio: media.createAudioDuplex(),
      voice,
      log
    });
    publicVoices.playThrough(live);
    return live;
  }

  function createAccountEngine(monitor: Monitor) {
    const view = createSharedView({
      media: media.mediaPort,
      screen: media.screenSource,
      log: {
        write: log
      }
    });
    return createGoogleEngine({
      live: createDirectLive({
        kind: EngineKind.GOOGLE,
        monitor,
        screen: view.source,
        session: {
          fetch: account.fetch,
          tokens: account.tokens,
          accountHeaders: account.headerLines
        }
      }),
      ask,
      voice,
      view,
      log: {
        write: log
      }
    });
  }

  const port: EnginesPort = {
    create({ kind, monitor }) {
      if (kind === EngineKind.GOOGLE) {
        return createAccountEngine(monitor);
      }

      if (kind === EngineKind.ANONYMOUS) {
        return createDirectLive({
          monitor,
          screen: media.screenSource
        }).engine;
      }

      return createApiKeyEngine({
        config: {
          apiKey: () => apiKey(settings),
          model: settings.model,
          voice: settings.voice
        },
        monitor,
        audio: media.createAudioDuplex(),
        screen: media.screenSource,
        log
      });
    }
  };
  return port;
}

export function createDisplaysPort(media: Pick<Media, "monitors" | "onDisplaysChanged">) {
  const port: DisplaysPort = {
    all: () => media.monitors.all(),
    active: () => media.monitors.active(),
    reconcile: ({ all, display }) =>
      media.monitors.reconcile({
        current: all,
        display
      }),
    onChanged: listener => media.onDisplaysChanged(() => listener())
  };
  return port;
}

// Windows' own list, for every kind of conversation; the running one moves to the device just saved
export function createAudioDevicesPort({
  kind,
  media,
  log
}: {
  kind: AudioDeviceKind;
  media: Pick<Media, "followAudioDevices">;
  log: (message: string) => void;
}) {
  async function useDevice() {
    try {
      await media.followAudioDevices();
    } catch (error) {
      log(`choosing the ${kind} failed: ${errorMessage(error)}`);
    }
  }

  const port: AudioDevicesPort = {
    list: () => listAudioDevices(kind),
    select() {
      void useDevice();
    }
  };
  return port;
}

// The Google account: the window to sign in with, and the session it leaves for the app's requests
export function createGooglePort({
  signInWindow,
  account,
  forgetVoices
}: {
  signInWindow: ReturnType<typeof connectSignIn>;
  account: Pick<GoogleAccountSession, "signIn" | "signOut" | "tokens">;
  // The voices saved were the account's before. Asked for before anyone hears of the change, so that
  // whoever then reads the list finds it gone
  forgetVoices: () => Promise<void>;
}) {
  const port: GooglePort = {
    signIn: () => signInWindow.open(),
    cancelSignIn: () => signInWindow.cancel(),
    async isSignedIn() {
      try {
        await account.tokens.get();
        return true;
      } catch (error) {
        const isEnded = error instanceof AnonymousError && error.failure === AnonymousFailure.SIGN_IN_REQUIRED;
        if (isEnded) {
          return false;
        }

        throw error;
      }
    },
    async signOut() {
      await Promise.all([account.signOut(), signInWindow.forgetBrowser(), forgetVoices()]);
    },
    async forgetSession() {
      await Promise.all([account.signOut(), forgetVoices()]);
    },
    onSignedIn: listener =>
      signInWindow.onSignedIn(({ cookies, account: person }) => {
        // In use at once; only the copy on the disk takes a moment. Neither rejects: each logs its failure
        void Promise.all([account.signIn(cookies), forgetVoices()]);
        listener(person);
      }),
    onSignInClosed: listener => signInWindow.onClosed(listener)
  };
  return port;
}

export function createUpdatesPort({ checker, installed }: { checker: UpdateChecker; installed: string | undefined }) {
  const port: UpdatesPort = {
    installed,
    get ready() {
      return checker.ready;
    },
    check: options => checker.check(options),
    install: () => checker.install(),
    onReadyChanged: listener => checker.events.onMessage(UpdateMessage.READY_CHANGED, () => listener()),
    watch: () => checker.watch()
  };
  return port;
}
