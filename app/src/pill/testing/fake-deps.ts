import {
  ConnectionMethod,
  type ExtensionSetup,
  type GoogleAccount,
  type GoogleWay,
  type PillNamed
} from "@gemini-live/protocol/view";

import type { EngineKind } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { PeripheralKind } from "@/contracts/peripheral.ts";
import { UpdateCheck } from "@/core/updates/update-checker.ts";
import type { KeyCheck } from "@/live/api/check-api-key.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { createFakeEngine } from "@/pill/testing/fake-engine.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { subscribe } from "@/pill/testing/subscribe.ts";

export const FAKE_EXTENSION_SETUP: ExtensionSetup = {
  folder: "extension-folder",
  isPathFirst: false
};

export const HEADSET: PillNamed = {
  id: "mic-1",
  name: "Headset"
};
export const DESK: PillNamed = {
  id: "mic-2",
  name: "Desk"
};

// How the next engine the pill creates behaves
export interface NextEngine {
  fail?: Error | undefined;
  gate?: Promise<void> | undefined;
  reportsLevels?: boolean;
}

// Everything the fake ports read, which a test changes to stage what the devices and settings say
interface FakeWorld {
  engineKind: EngineKind;
  hasApiKey: boolean;
  googleWay: GoogleWay;
  googleAccount: GoogleAccount | null;
  isExtensionLinked: boolean;
  // What Gemini Live answers when the pill checks a key
  keyCheck: KeyCheck;
  microphoneId: string | null;
  isAutoUpdateOn: boolean;
  displays: readonly Monitor[];
  active: Monitor;
  microphones: readonly PillNamed[];
  readyVersion: string | undefined;
  isInstallOk: boolean;
  checkResult: UpdateCheck;
  isScreenReaderOn: boolean;
  isCameraAccessDenied: boolean;
  cameraUsers: string[];
}

export function createFakeWorld({ engineKind, hasApiKey }: { engineKind: EngineKind; hasApiKey: boolean }) {
  const world: FakeWorld = {
    engineKind,
    hasApiKey,
    googleWay: ConnectionMethod.SIGN_IN,
    googleAccount: null,
    isExtensionLinked: false,
    keyCheck: {
      isUsable: true
    },
    microphoneId: null,
    isAutoUpdateOn: true,
    displays: [PRIMARY, SECONDARY],
    active: PRIMARY,
    microphones: [HEADSET, DESK],
    readyVersion: undefined,
    isInstallOk: true,
    checkResult: UpdateCheck.UP_TO_DATE,
    isScreenReaderOn: false,
    isCameraAccessDenied: false,
    cameraUsers: []
  };
  return world;
}

// The listeners the pill subscribes through the ports, for a test to call
interface FakeListeners {
  displays: Set<() => void>;
  updates: Set<() => void>;
  extension: Set<(isNeeded: boolean) => void>;
  signedIn: Set<(account: GoogleAccount | null) => void>;
  extensionLink: Set<(isLinked: boolean) => void>;
  screenReader: Set<() => void>;
  peripherals: Set<(kind: PeripheralKind) => void>;
  chromium: Set<(isInstalled: boolean) => void>;
}

export function createFakeListeners() {
  const listeners: FakeListeners = {
    displays: new Set(),
    updates: new Set(),
    extension: new Set(),
    signedIn: new Set(),
    extensionLink: new Set(),
    screenReader: new Set(),
    peripherals: new Set(),
    chromium: new Set()
  };
  return listeners;
}

function createFakeSettings({ world, calls }: { world: FakeWorld; calls: string[] }) {
  return {
    get engine() {
      return world.engineKind;
    },
    get microphoneId() {
      return world.microphoneId;
    },
    get hasApiKey() {
      return world.hasApiKey;
    },
    get isAutoUpdateOn() {
      return world.isAutoUpdateOn;
    },
    get googleWay() {
      return world.googleWay;
    },
    setGoogleWay(way) {
      world.googleWay = way;
      return Promise.resolve();
    },
    get googleAccount() {
      return world.googleAccount;
    },
    setGoogleAccount(account) {
      world.googleAccount = account;
      return Promise.resolve();
    },
    setEngine(kind) {
      world.engineKind = kind;
      return Promise.resolve();
    },
    setMicrophoneId(id) {
      world.microphoneId = id;
      return Promise.resolve();
    },
    checkApiKey(key) {
      calls.push(`checkApiKey ${key}`);
      return Promise.resolve(world.keyCheck);
    },
    setApiKey(key) {
      calls.push(`setApiKey ${key}`);
      world.hasApiKey = true;
      return Promise.resolve();
    },
    setAutoUpdate(isOn) {
      world.isAutoUpdateOn = isOn;
      return Promise.resolve();
    }
  } satisfies PillDeps["settings"];
}

function createFakeDisplays({ world, listeners }: { world: FakeWorld; listeners: FakeListeners }) {
  return {
    all: () => world.displays,
    active: () => world.active,
    reconcile({ all, display }) {
      const survivor = all.find(candidate => candidate.deviceName === display.deviceName);
      return survivor ?? world.active;
    },
    onChanged: listener =>
      subscribe({
        listeners: listeners.displays,
        listener
      })
  } satisfies PillDeps["displays"];
}

function createFakeShareBorder(calls: string[]) {
  return {
    cover: monitor => calls.push(`cover ${monitor.index}`),
    hideBorder: () => calls.push("hideBorder")
  } satisfies PillDeps["shareBorder"];
}

function createFakeUpdates({
  world,
  calls,
  listeners,
  isPackaged
}: {
  world: FakeWorld;
  calls: string[];
  listeners: FakeListeners;
  isPackaged: boolean;
}) {
  return {
    installed: isPackaged ? "1.0.0" : undefined,
    get ready() {
      return world.readyVersion === undefined ? undefined : { version: world.readyVersion };
    },
    check({ isManual }) {
      calls.push(`check ${isManual}`);
      return Promise.resolve(world.checkResult);
    },
    install: () => world.isInstallOk,
    onReadyChanged: listener =>
      subscribe({
        listeners: listeners.updates,
        listener
      }),
    watch() {
      calls.push("watch");
      return () => calls.push("unwatch");
    }
  } satisfies PillDeps["updates"];
}

function createFakeShell({ world, calls, listeners }: { world: FakeWorld; calls: string[]; listeners: FakeListeners }) {
  return {
    google: {
      onSignedIn: listener =>
        subscribe({
          listeners: listeners.signedIn,
          listener
        }),
      onExtensionLinkChanged: listener =>
        subscribe({
          listeners: listeners.extensionLink,
          listener
        }),
      isExtensionLinked: () => Promise.resolve(world.isExtensionLinked),
      beginExtensionSetup({ isPageOpened }: { isPageOpened: boolean }) {
        calls.push(isPageOpened ? "beginExtensionSetup" : "beginExtensionSetup (no page)");
        return Promise.resolve(FAKE_EXTENSION_SETUP.folder);
      },
      signIn() {
        calls.push("signInGoogle");
        return Promise.resolve();
      },
      signOut() {
        calls.push("signOutGoogle");
        return Promise.resolve();
      },
      // Not logged: it follows the saved setting, which the tests read directly
      setGoogleWay: () => undefined
    },
    microphones: {
      list: () => Promise.resolve(world.microphones),
      select(id) {
        calls.push(`selectMicrophone ${id}`);
      }
    },
    voices: {
      list: () =>
        Promise.resolve({
          voices: [],
          current: null
        }),
      preview: () => Promise.resolve(),
      use: () => Promise.resolve(),
      close: () => Promise.resolve()
    },
    previousApp: {
      settle() {
        calls.push("settle");
        return Promise.resolve();
      },
      restore: () => calls.push("restore")
    },
    window: {
      bringToFront: () => calls.push("bringToFront"),
      restorePreviousApp: () => calls.push("restorePreviousApp"),
      moveBy: ({ deltaX, deltaY }) => calls.push(`moveBy ${deltaX} ${deltaY}`),
      clipTo: ({ region }) => calls.push(`clipTo ${JSON.stringify(region)}`)
    }
  } satisfies Pick<PillDeps, "google" | "microphones" | "previousApp" | "voices" | "window">;
}

function createFakeEnginesPort({
  engines,
  listeners,
  queue
}: {
  engines: FakeEngine[];
  listeners: FakeListeners;
  queue: { next: NextEngine };
}) {
  return {
    create({ kind, monitor }) {
      const { next } = queue;
      const fake = createFakeEngine({
        kind,
        monitor,
        hasLevels: next.reportsLevels ?? false,
        extensionListeners: listeners.extension
      });
      fake.startControl.fail = next.fail;
      fake.startControl.gate = next.gate;
      queue.next = {};
      engines.push(fake);
      return fake.engine;
    }
  } satisfies PillDeps["engines"];
}

// Every port the pill controller takes, over the fake world: what the pill asks of them lands in
// `calls`, what it logs in `logs`, and each engine it creates in `engines`
export function createFakeDeps({
  world,
  engines,
  calls,
  logs,
  listeners,
  queue,
  isPackaged
}: {
  world: FakeWorld;
  engines: FakeEngine[];
  calls: string[];
  logs: string[];
  listeners: FakeListeners;
  queue: { next: NextEngine };
  isPackaged: boolean;
}) {
  return {
    ...createFakeShell({
      world,
      calls,
      listeners
    }),
    settings: createFakeSettings({
      world,
      calls
    }),
    displays: createFakeDisplays({
      world,
      listeners
    }),
    updates: createFakeUpdates({
      world,
      calls,
      listeners,
      isPackaged
    }),
    engines: createFakeEnginesPort({
      engines,
      listeners,
      queue
    }),
    shareBorder: createFakeShareBorder(calls),
    cameraAccess: {
      isDenied: () => world.isCameraAccessDenied,
      openSettings() {
        calls.push("openCameraSettings");
      },
      usersNow: () => Promise.resolve(world.cameraUsers)
    },
    chromium: {
      onChanged: listener =>
        subscribe({
          listeners: listeners.chromium,
          listener
        })
    },
    peripherals: {
      onChanged: listener =>
        subscribe({
          listeners: listeners.peripherals,
          listener
        })
    },
    screenReader: {
      isOn: () => world.isScreenReaderOn,
      onChanged: listener =>
        subscribe({
          listeners: listeners.screenReader,
          listener
        })
    },
    openExternal: uri => calls.push(`open ${uri}`),
    openLogFolder: () => calls.push("openLogFolder"),
    pageTitle: () => Promise.resolve(undefined),
    copyText(text) {
      calls.push(`copy ${text}`);
      return Promise.resolve();
    },
    quit: () => calls.push("quit"),
    log: message => logs.push(message),
    delay: () => Promise.resolve()
  } satisfies PillDeps;
}
