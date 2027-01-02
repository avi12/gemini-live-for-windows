import { appDataDir } from "@gemini-live/protocol/app-data";

import { accountCachePathIn } from "@/anonymous/voices/cache.ts";
import { fetchAndSaveVoices } from "@/anonymous/voices/cached-voices.ts";
import { EngineKind } from "@/contracts/live-engine.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import { CAMERA_SETTINGS_URI, cameraUsersNow, isCameraAccessDenied } from "@/core/devices/camera-access.ts";
import { watchPeripherals } from "@/core/devices/peripherals.ts";
import { logFolder } from "@/core/log/log-folder.ts";
import type { Settings } from "@/core/settings/settings-file.ts";
import { saveSettings } from "@/core/settings/settings.ts";
import { openExternal, openFolder, openSettingsPage } from "@/core/shell/open-external.ts";
import { createUpdateChecker } from "@/core/updates/update-checker.ts";
import { connectSignIn, openSignInLink } from "@/google/remote/sign-in-link.ts";
import { fetchAccountVoices } from "@/google/voices/account-voices.ts";
import { delay } from "@/lib/delay.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { copyTextWithPowerShell } from "@/lib/windows/clipboard.ts";
import { createTonePlayer } from "@/media/audio/tones/tone-player.ts";
import { createMedia } from "@/media/media.ts";
import { connectOverlayWindows } from "@/overlays/controller-link.ts";
import { fetchPageTitle } from "@/pill/captions/page-title.ts";
import { createPillController, takeOverPillController } from "@/pill/controller.ts";
import type { PillCarry } from "@/pill/controller.ts";
import { openPillLink } from "@/pill/host/host-link.ts";
import { createPreviousApp } from "@/pill/host/previous-app.ts";
import { createSettingsPort } from "@/pill/host/settings-port.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { spawnAppWorker } from "@/wiring/dev/dev-workers.ts";
import { WorkerEntry } from "@/wiring/dev/worker-entries.ts";
import {
  createAudioDevicesPort,
  createDisplaysPort,
  createEnginesPort,
  createGooglePort,
  createUpdatesPort
} from "@/wiring/main-thread/controller/pill-ports.ts";
import { createPublicVoicesPort, forgetAccountVoices } from "@/wiring/main-thread/controller/public-voices-port.ts";
import { createRebuildableController, isAtRest } from "@/wiring/main-thread/controller/rebuildable-controller.ts";
import { openGoogleAccount } from "@/wiring/main-thread/google-account-session.ts";
import type { ShippedFiles } from "@/wiring/main-thread/shipped-files.ts";
import type { Channels } from "@/wiring/main-thread/ui-worker/channels.ts";

interface ControllerOptions {
  settings: Settings;
  installedVersion: string | undefined;
  files: ShippedFiles;
  channels: Channels;
  quit: () => void;
  log: (message: string) => void;
}

// The Google account and the voices, which keep nothing in memory that is not on the disk too. So a dev hot
// swap makes them again while the pill is at rest: one made before the code it runs by then would fail
function buildAccountParts({ settings, log }: Pick<ControllerOptions, "settings" | "log">) {
  const account = openGoogleAccount();
  return {
    account,
    // Knows the running conversation, which a voice's sample is heard in
    publicVoices: createPublicVoicesPort({
      dataDir: appDataDir(),
      chosen: () => settings.publicVoice,
      choose({ id, setAside }) {
        settings.publicVoice = id;
        settings.accountVoice = setAside;
        return saveSettings(settings);
      },
      account: {
        setAside: () => settings.accountVoice,
        isInUse: () => settings.engine === EngineKind.GOOGLE,
        load: () =>
          fetchAndSaveVoices({
            filePath: accountCachePathIn(appDataDir()),
            fetchVoices: () => fetchAccountVoices(account)
          })
      },
      log
    })
  };
}

// What is built once and outlives a dev hot swap: the media workers, the links to the UI worker's sign-in
// window, pill window and overlays, and the update checker. Rebuilding any of them would drop the session
// or the window behind it.
function buildControllerResources(options: ControllerOptions) {
  const { settings, installedVersion, files, channels, log } = options;
  const logger = { write: log };
  return {
    ...buildAccountParts(options),
    media: createMedia({
      log,
      audioDevices: () => settings,
      audioWorkerUrl: files.audioWorkerUrl,
      uiaWorkerUrl: files.uiaWorkerUrl,
      spawnScreenCaptureWorker: () =>
        spawnAppWorker({
          entry: WorkerEntry.SCREEN_CAPTURE,
          url: files.screenCaptureWorkerUrl
        }),
      cameraWorkerUrl: files.cameraWorkerUrl
    }),
    signInLink: openSignInLink({
      transport: channels.transports.google,
      log: logger
    }),
    pillLink: openPillLink({
      transport: channels.transports.pill,
      log
    }),
    overlays: connectOverlayWindows({
      transport: channels.transports.overlays,
      log: logger
    }),
    checker: createUpdateChecker({
      installed: installedVersion,
      isCheckEnabled: () => settings.checkForUpdates
    })
  };
}

type ControllerResources = ReturnType<typeof buildControllerResources>;

// Puts the controller in front of the window. Serving builds the first view, which fails while a file is
// saved half way; the controller then lets go of what it already watches (the update events take one
// listener only), or every later swap would fail on the listener this one left behind.
function serveOrLetGo({
  resources,
  controller
}: {
  resources: ControllerResources;
  controller: ReturnType<typeof createPillController>;
}) {
  try {
    return resources.pillLink.serve(controller);
  } catch (error) {
    controller.dispose();
    throw error;
  }
}

// The logic over the resources: the pill controller, serving the pill's window. Made again on each
// dev hot swap, so every closure in it is the newest code; `stop` lets go of its subscriptions.
function buildControllerLogic({
  options,
  resources,
  carried
}: {
  options: ControllerOptions;
  resources: ControllerResources;
  carried: PillCarry | undefined;
}) {
  const isRenewalSafe = carried !== undefined && isAtRest(carried.state);
  if (isRenewalSafe) {
    Object.assign(resources, buildAccountParts(options));
    options.log("dev: made the Google account and the voices again");
  }

  const deps = buildPillDeps({
    options,
    resources
  });
  const controller = carried
    ? takeOverPillController({
        deps,
        carried
      })
    : createPillController(deps);
  const serving = {
    stop: serveOrLetGo({
      resources,
      controller
    })
  };
  return {
    controller,
    stop() {
      serving.stop();
      controller.dispose();
    },
    resume() {
      controller.resume();
      serving.stop = resources.pillLink.serve(controller);
    }
  };
}

// The pill controller over the real devices, engines and windows. The UI worker's ends of the
// links it uses are in `channels`; the pill's window answers on the first of them. Its logic is
// rebuilt over the same resources on each dev hot swap (rebuildable-controller.ts).
export function buildController(options: ControllerOptions) {
  const resources = buildControllerResources(options);
  return createRebuildableController(carried =>
    buildControllerLogic({
      options,
      resources,
      carried
    })
  );
}

function buildPillDeps({
  options: { settings, installedVersion, quit, log },
  resources
}: {
  options: ControllerOptions;
  resources: ControllerResources;
}) {
  const { media, account, signInLink, overlays, pillLink, checker, publicVoices } = resources;
  return {
    settings: createSettingsPort({
      settings,
      onEngineChosen: () => publicVoices.followEngine(),
      log
    }),
    engines: createEnginesPort({
      settings,
      media,
      account,
      publicVoices,
      log
    }),
    google: createGooglePort({
      signInWindow: connectSignIn(signInLink),
      account,
      forgetVoices: () =>
        forgetAccountVoices({
          dataDir: appDataDir(),
          log
        })
    }),
    displays: createDisplaysPort(media),
    microphones: createAudioDevicesPort({
      kind: PeripheralKind.MICROPHONE,
      media,
      log
    }),
    speakers: createAudioDevicesPort({
      kind: PeripheralKind.SPEAKER,
      media,
      log
    }),
    voices: publicVoices.port,
    shareBorder: overlays.shareBorder,
    previousApp: createPreviousApp({
      window: pillLink.windowPort,
      delay
    }),
    window: pillLink.windowPort,
    updates: createUpdatesPort({
      checker,
      installed: installedVersion
    }),
    peripherals: {
      onChanged: watchPeripherals
    },
    cameraAccess: {
      isDenied: isCameraAccessDenied,
      openSettings: () => openSettingsPage({ uri: CAMERA_SETTINGS_URI }),
      usersNow: cameraUsersNow
    },
    playTone: createTonePlayer({
      dataDir: appDataDir(),
      speakerId: () => settings.speakerId,
      log
    }),
    openExternal: uri => openExternal({ uri }),
    openLogFolder: () => openFolder({ folderPath: logFolder() }),
    pageTitle: url => fetchPageTitle({ url }),
    copyText: text =>
      copyTextWithPowerShell(text).catch((error: unknown) => {
        log(`clipboard busy: ${errorMessage(error)}`);
      }),
    quit,
    log,
    delay
  } satisfies PillDeps;
}
