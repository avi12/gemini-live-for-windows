import type { GoogleAccount, PillNamed, VoiceChoices } from "@gemini-live/protocol/view";

import type { EngineKind } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { PeripheralKind } from "@/contracts/peripheral.ts";
import { UpdateCheck } from "@/core/updates/update-checker.ts";
import type { KeyCheck } from "@/live/api/check-api-key.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { createFakeEngine } from "@/pill/testing/fake-engine.ts";
import type { FakeEngine } from "@/pill/testing/fake-engine.ts";
import { PRIMARY, SECONDARY } from "@/pill/testing/fake-monitors.ts";
import { createFakeVoices } from "@/pill/testing/fake-voices.ts";
import { subscribe } from "@/pill/testing/subscribe.ts";

export const HEADSET: PillNamed = {
  id: "mic-1",
  name: "Headset"
};
export const DESK: PillNamed = {
  id: "mic-2",
  name: "Desk"
};

export const LOUDSPEAKER: PillNamed = {
  id: "speaker-1",
  name: "Loudspeaker"
};

// How the next engine the pill creates behaves
export interface NextEngine {
  // It cannot even be made
  unmakeable?: Error;
  fail?: Error | undefined;
  gate?: Promise<void> | undefined;
  reportsLevels?: boolean;
}

// Everything the fake ports read, which a test changes to stage what the devices and settings say
interface FakeWorld {
  engineKind: EngineKind;
  hasApiKey: boolean;
  googleAccount: GoogleAccount | null;
  // What Gemini Live answers when the pill checks a key
  keyCheck: KeyCheck;
  microphoneId: string | null;
  speakerId: string | null;
  isAutoUpdateOn: boolean;
  displays: readonly Monitor[];
  active: Monitor;
  microphones: readonly PillNamed[];
  speakers: readonly PillNamed[];
  readyVersion: string | undefined;
  isInstallOk: boolean;
  checkResult: UpdateCheck;
  isCameraAccessDenied: boolean;
  cameraUsers: string[];
  voices: VoiceChoices;
  isVoiceListOutdated: boolean;
  voicesAnswered: Promise<void>;
  // Settles once the next voice sample has been heard
  sampleSilent: Promise<void>;
  // How long a conversation takes to go, and a chosen engine to be saved
  takeTime: () => Promise<void>;
  // Conversations made while another was still there
  besideAnother: number;
  // Why a chosen engine cannot be saved
  saveFailure: Error | undefined;
  // Google still takes the sign-in saved here
  isSignInTaken: boolean;
  // Why the sign-in window cannot open
  signInFailure: Error | undefined;
}

export function createFakeWorld({ engineKind, hasApiKey }: { engineKind: EngineKind; hasApiKey: boolean }) {
  const world: FakeWorld = {
    engineKind,
    hasApiKey,
    googleAccount: null,
    keyCheck: {
      isUsable: true
    },
    microphoneId: null,
    speakerId: null,
    isAutoUpdateOn: true,
    displays: [PRIMARY, SECONDARY],
    active: PRIMARY,
    microphones: [HEADSET, DESK],
    speakers: [LOUDSPEAKER],
    readyVersion: undefined,
    isInstallOk: true,
    checkResult: UpdateCheck.UP_TO_DATE,
    isCameraAccessDenied: false,
    cameraUsers: [],
    isVoiceListOutdated: false,
    voicesAnswered: Promise.resolve(),
    sampleSilent: Promise.resolve(),
    takeTime: () => Promise.resolve(),
    besideAnother: 0,
    saveFailure: undefined,
    isSignInTaken: true,
    signInFailure: undefined,
    voices: {
      voices: [],
      current: null
    }
  };
  return world;
}

// The listeners the pill subscribes through the ports, for a test to call
interface FakeListeners {
  displays: Set<() => void>;
  updates: Set<() => void>;
  signedIn: Set<(account: GoogleAccount | null) => void>;
  signInClosed: Set<() => void>;
  peripherals: Set<(kind: PeripheralKind) => void>;
}

export function createFakeListeners() {
  const listeners: FakeListeners = {
    displays: new Set(),
    updates: new Set(),
    signedIn: new Set(),
    signInClosed: new Set(),
    peripherals: new Set()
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
    get speakerId() {
      return world.speakerId;
    },
    get hasApiKey() {
      return world.hasApiKey;
    },
    get isAutoUpdateOn() {
      return world.isAutoUpdateOn;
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
      return world.saveFailure ? Promise.reject(world.saveFailure) : world.takeTime();
    },
    setMicrophoneId(id) {
      world.microphoneId = id;
      return Promise.resolve();
    },
    setSpeakerId(id) {
      world.speakerId = id;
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
      onSignInClosed: listener =>
        subscribe({
          listeners: listeners.signInClosed,
          listener
        }),
      signIn() {
        calls.push("signInGoogle");
        return world.signInFailure ? Promise.reject(world.signInFailure) : Promise.resolve();
      },
      cancelSignIn() {
        calls.push("cancelSignIn");
        return Promise.resolve();
      },
      isSignedIn: () => Promise.resolve(world.isSignInTaken),
      signOut() {
        calls.push("signOutGoogle");
        return Promise.resolve();
      },
      forgetSession() {
        calls.push("forgetGoogleSession");
        return Promise.resolve();
      }
    },
    microphones: {
      list: () => Promise.resolve(world.microphones),
      select(id) {
        calls.push(`selectMicrophone ${id}`);
      }
    },
    speakers: {
      list: () => Promise.resolve(world.speakers),
      select(id) {
        calls.push(`selectSpeaker ${id}`);
      }
    },
    voices: createFakeVoices({
      name: "voices",
      calls,
      list: () => world.voices,
      answered: () => world.voicesAnswered,
      silent: () => world.sampleSilent,
      isOutdated: () => world.isVoiceListOutdated
    }),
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
      moveBy: ({ deltaX, deltaY }) => calls.push(`moveBy ${deltaX} ${deltaY}`)
    }
  } satisfies Pick<PillDeps, "google" | "microphones" | "speakers" | "previousApp" | "voices" | "window">;
}

function createFakeEnginesPort({
  world,
  engines,
  queue
}: {
  world: FakeWorld;
  engines: FakeEngine[];
  queue: { next: NextEngine };
}) {
  return {
    create({ kind, monitor }) {
      const { next } = queue;
      if (next.unmakeable) {
        queue.next = {};
        throw next.unmakeable;
      }

      world.besideAnother += engines.filter(({ calls }) => calls.gone === 0).length;
      const fake = createFakeEngine({
        kind,
        monitor,
        hasLevels: next.reportsLevels ?? false,
        leave: () => world.takeTime()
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
      world,
      engines,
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
    peripherals: {
      onChanged: listener =>
        subscribe({
          listeners: listeners.peripherals,
          listener
        })
    },
    playTone: tone => calls.push(`tone ${tone}`),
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
