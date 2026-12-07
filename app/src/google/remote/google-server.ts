import type { GoogleAccount } from "@gemini-live/protocol/view";
import { defineMessaging } from "winui-svelte/messaging";
import type { Transport } from "winui-svelte/state/host";

import type { LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { Logger } from "@/google/ports.ts";
import { unwrapParsed } from "@/lib/unwrap-parsed.ts";

import { GoogleMessage } from "./protocol.ts";
import type { GoogleProtocol, Microphones } from "./protocol.ts";
import {
  createEngineSchema,
  engineRefSchema,
  liveEventSchema,
  selectMicrophoneSchema,
  setMutedSchema,
  setRegionSchema,
  shareSchema,
  useCameraSchema
} from "./protocol.ts";

// What the server needs of the Google services: createGoogleServices satisfies it
export interface GoogleHostServices {
  createEngine(monitor: Monitor): LiveEngine;
  signIn(): Promise<void>;
  onSignedIn(listener: (account: GoogleAccount | null) => void): () => void;
  readonly isExtensionLinked: boolean;
  onExtensionLinkChanged(listener: (isLinked: boolean) => void): () => void;
  setMicrophone(id: string | null): unknown;
  listMicrophones(): Promise<
    readonly {
      id: string;
      label: string;
    }[]
  >;
}

// The UI worker's end of the Google link: runs the engines the controller asks for and sends back
// what they raise
export function serveGoogle({
  transport,
  services,
  log
}: {
  transport: Transport;
  services: GoogleHostServices;
  log: Logger;
}) {
  const messaging = defineMessaging<GoogleProtocol>({
    transport,
    onError: error => log.write(`google: ${error.message}`)
  });
  const engines = new Map<number, LiveEngine>();
  const live = {
    stops: serveHandlers({
      messaging,
      services,
      engines
    })
  };

  return {
    // Dev hot swap: serves the link again with handlers of the newest code over `next`; the engines,
    // and the Live sessions in them, stay
    reserve(next: GoogleHostServices) {
      for (const stop of live.stops) {
        stop();
      }
      live.stops = serveHandlers({
        messaging,
        services: next,
        engines
      });
    },
    close: () => messaging.close()
  };
}

// Every handler of the link; each returned function removes one
function serveHandlers({
  messaging,
  services,
  engines
}: {
  messaging: Messaging;
  services: GoogleHostServices;
  engines: Map<number, LiveEngine>;
}) {
  return [
    ...serveEngineLifecycle({
      messaging,
      services,
      engines
    }),
    ...serveEngineControls({
      messaging,
      engines
    }),
    ...serveMicrophones({
      messaging,
      services
    }),
    messaging.onMessage(GoogleMessage.SIGN_IN, () => services.signIn()),
    messaging.onMessage(GoogleMessage.EXTENSION_LINK_STATE, () => services.isExtensionLinked),
    services.onExtensionLinkChanged(isLinked =>
      messaging.notify(GoogleMessage.EXTENSION_LINK, {
        isLinked
      })
    ),
    services.onSignedIn(account =>
      messaging.notify(GoogleMessage.SIGNED_IN, {
        account
      })
    )
  ];
}

type Messaging = ReturnType<typeof defineMessaging<GoogleProtocol>>;

function find({ engines, data }: { engines: Map<number, LiveEngine>; data: unknown }) {
  const { engineId } = unwrapParsed(engineRefSchema.safeParse(data));
  const engine = engines.get(engineId);
  if (!engine) {
    throw new Error(`There is no engine ${engineId}`);
  }

  return {
    engineId,
    engine
  };
}

function serveEngineLifecycle({
  messaging,
  services,
  engines
}: {
  messaging: Messaging;
  services: GoogleHostServices;
  engines: Map<number, LiveEngine>;
}) {
  return [
    messaging.onMessage(GoogleMessage.CREATE_ENGINE, message => {
      const { engineId, monitor } = unwrapParsed(createEngineSchema.safeParse(message.data));
      const engine = services.createEngine(monitor);
      engines.set(engineId, engine);
      engine.onEvent(event =>
        messaging.notify(GoogleMessage.EVENT, {
          engineId,
          event: liveEventSchema.parse(event)
        })
      );
      engine.onExtensionNeeded(isNeeded =>
        messaging.notify(GoogleMessage.EXTENSION_NEEDED, {
          engineId,
          isNeeded
        })
      );
    }),
    messaging.onMessage(GoogleMessage.DISPOSE, async message => {
      const { engineId, engine } = find({
        engines,
        data: message.data
      });
      engines.delete(engineId);
      await engine.dispose();
    })
  ];
}

function serveEngineControls({ messaging, engines }: { messaging: Messaging; engines: Map<number, LiveEngine> }) {
  function engineOf(data: unknown) {
    return find({
      engines,
      data
    }).engine;
  }

  return [
    messaging.onMessage(GoogleMessage.START, message => engineOf(message.data).start()),
    messaging.onMessage(GoogleMessage.SET_MUTED, message => {
      const { isMuted } = unwrapParsed(setMutedSchema.safeParse(message.data));
      engineOf(message.data).isMuted = isMuted;
    }),
    messaging.onMessage(GoogleMessage.SHARE, message => {
      const { monitor } = unwrapParsed(shareSchema.safeParse(message.data));
      engineOf(message.data).share(monitor);
    }),
    messaging.onMessage(GoogleMessage.SET_REGION, message => {
      const { region } = unwrapParsed(setRegionSchema.safeParse(message.data));
      engineOf(message.data).region = region ?? undefined;
    }),
    messaging.onMessage(GoogleMessage.USE_CAMERA, message => {
      const { isOn } = unwrapParsed(useCameraSchema.safeParse(message.data));
      return engineOf(message.data).useCamera(isOn);
    })
  ];
}

function serveMicrophones({ messaging, services }: { messaging: Messaging; services: GoogleHostServices }) {
  return [
    messaging.onMessage(GoogleMessage.SELECT_MICROPHONE, message => {
      const { id } = unwrapParsed(selectMicrophoneSchema.safeParse(message.data));
      services.setMicrophone(id);
    }),
    messaging.onMessage(GoogleMessage.LIST_MICROPHONES, async () => {
      const listed = await services.listMicrophones();
      const microphones: Microphones = listed.map(({ id, label }) => ({
        id,
        name: label
      }));
      return microphones;
    })
  ];
}
