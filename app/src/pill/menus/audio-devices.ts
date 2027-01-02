import type { AudioDeviceKind } from "@/contracts/peripheral.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { askAnew } from "@/pill/menus/newest-ask.ts";

const WINDOWS_DEFAULT = "Default (Windows)";

// Each kind's place in the state, its port and its setting, said once
function deviceOf({ context: { state, deps }, kind }: { context: PillContext; kind: AudioDeviceKind }) {
  if (kind === PeripheralKind.MICROPHONE) {
    return {
      port: deps.microphones,
      listed: () => state.microphones,
      keepList(devices: PillContext["state"]["microphones"]) {
        state.microphones = devices;
      },
      save: (id: string | null) => deps.settings.setMicrophoneId(id)
    };
  }

  return {
    port: deps.speakers,
    listed: () => state.speakers,
    keepList(devices: PillContext["state"]["speakers"]) {
      state.speakers = devices;
    },
    save: (id: string | null) => deps.settings.setSpeakerId(id)
  };
}

async function listDevices({ context, kind }: { context: PillContext; kind: AudioDeviceKind }) {
  const device = deviceOf({
    context,
    kind
  });
  const ask = askAnew(device.port);
  const devices = await device.port.list();
  // Asked again since, as a headset comes off in two steps: this may still list what is gone by now
  if (ask.aborted) {
    return;
  }

  device.keepList(devices);
  context.changed();
}

export function refreshDevices({ context, kind }: { context: PillContext; kind: AudioDeviceKind }) {
  runInBackground({
    context,
    task: listDevices({
      context,
      kind
    }),
    name: `listing ${kind}s`
  });
}

export function refreshAudioDevices(context: PillContext) {
  for (const kind of [PeripheralKind.MICROPHONE, PeripheralKind.SPEAKER] as const) {
    refreshDevices({
      context,
      kind
    });
  }
}

/** Keeps a choice and uses it at once, in the middle of a conversation too. Null is Windows' default. */
export async function chooseDevice({
  context,
  kind,
  id
}: {
  context: PillContext;
  kind: AudioDeviceKind;
  id: string | null;
}) {
  const device = deviceOf({
    context,
    kind
  });
  const found = device.listed().find(listed => listed.id === id);
  const isUnknown = id !== null && found === undefined;
  if (isUnknown) {
    throw new Error(`There is no ${kind} '${id}'`);
  }

  // The settings have it from here on, and the menu marks it: used whatever becomes of the file
  const saved = device.save(id);
  device.port.select(id);
  context.deps.log(`${kind} -> ${found?.name ?? WINDOWS_DEFAULT}`);
  await saved;
}
