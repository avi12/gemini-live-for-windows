import { EngineKind } from "@/contracts/live-engine.ts";
import { connectExtension } from "@/core/link/extension-setup.ts";
import type { Settings } from "@/core/settings/settings-file.ts";
import { apiKey } from "@/core/settings/settings.ts";
import type { UpdateChecker } from "@/core/updates/update-checker.ts";
import { UpdateMessage } from "@/core/updates/update-protocol.ts";
import type { connectGoogle } from "@/google/remote/google-client.ts";
import { createApiKeyEngine } from "@/live/engine/api-key-engine.ts";
import type { Media } from "@/media/media.ts";
import type { DisplaysPort, EnginesPort, GooglePort, MicrophonesPort, UpdatesPort, VoicesPort } from "@/pill/ports.ts";

type GoogleLink = ReturnType<typeof connectGoogle>;

// Both kinds of conversation behind the pill's one factory: the Google engine runs on the UI
// worker and is reached over the link, the API-key engine runs here on its own devices
export function createEnginesPort({
  settings,
  media,
  google,
  log
}: {
  settings: Settings;
  media: Pick<Media, "createAudioDuplex" | "screenSource">;
  google: Pick<GoogleLink, "createEngine">;
  log: (message: string) => void;
}) {
  const port: EnginesPort = {
    create({ kind, monitor }) {
      const isGoogle = kind === EngineKind.GOOGLE;
      if (isGoogle) {
        return google.createEngine(monitor);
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

export function createMicrophonesPort(google: Pick<GoogleLink, "microphones">) {
  const port: MicrophonesPort = {
    list: () => google.microphones.list(),
    select: id => google.microphones.select(id)
  };
  return port;
}

export function createVoicesPort(google: Pick<GoogleLink, "voices">) {
  const port: VoicesPort = {
    list: () => google.voices.list(),
    preview: voice => google.voices.preview(voice),
    use: voice => google.voices.use(voice),
    close: () => google.voices.close()
  };
  return port;
}

// Google account auth: in-app WebView2 sign-in, or the companion extension's setup steps
export function createGooglePort({
  extensionDirectory,
  google
}: {
  extensionDirectory: string;
  google: Pick<
    GoogleLink,
    "signIn" | "signOut" | "setGoogleWay" | "onSignedIn" | "onExtensionLinkChanged" | "isExtensionLinked"
  >;
}) {
  const port: GooglePort = {
    beginExtensionSetup: ({ isPageOpened }) =>
      connectExtension({
        shippedDir: extensionDirectory,
        isPageOpened
      }),
    signIn: () => google.signIn(),
    signOut: () => google.signOut(),
    setGoogleWay: way => google.setGoogleWay(way),
    onSignedIn: listener => google.onSignedIn(listener),
    onExtensionLinkChanged: listener => google.onExtensionLinkChanged(listener),
    isExtensionLinked: () => google.isExtensionLinked()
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
