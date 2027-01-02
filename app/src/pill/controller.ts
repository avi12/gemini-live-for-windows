import { isUntitledLink } from "@gemini-live/protocol/view";
import type { PillAction, PillLink } from "@gemini-live/protocol/view";

import type { Monitor } from "@/contracts/monitor.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import type { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { createTurn } from "@/lib/state/turn.ts";
import { applyAction } from "@/pill/actions/apply-action.ts";
import { createCaptionLog } from "@/pill/captions/caption-log.ts";
import type { CaptionLog } from "@/pill/captions/caption-log.ts";
import { createPillState } from "@/pill/context.ts";
import type { PillContext, PillState } from "@/pill/context.ts";
import { refreshDevices } from "@/pill/menus/audio-devices.ts";
import { onSignedIn, onSignInClosed } from "@/pill/menus/connect/use-google-engine.ts";
import { onDisplaysChanged } from "@/pill/menus/displays.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { followFlow, startConversation } from "@/pill/session/conversation.ts";
import { handleTrigger } from "@/pill/session/key-trigger.ts";
import { followCards } from "@/pill/session/session-state.ts";
import { followTones } from "@/pill/session/tones.ts";
import { buildView } from "@/pill/view/view-builder.ts";
import { createViewPublisher } from "@/pill/view/view-publisher.ts";

// What a rebuilt controller takes over from the one before it (a dev hot swap): the state with the
// conversation in it, the captions, and where the older controller's changes now go
export interface PillCarry {
  readonly state: PillState;
  readonly captions: CaptionLog;
  // Has the newer controller follow what the older one changes (its engine's events, its captions)
  follow(changed: () => void): void;
  // The older controller follows its changes itself after all, when its successor failed to build
  takeBack(): void;
}

// State handed over by older code lacks the fields newer code added (a dev hot swap that adds one): they
// are filled in place with their starting values, as the older code's handlers still hold this object
function withNewFields(state: PillState) {
  const fresh = createPillState();
  const missing = Object.entries(Object.getOwnPropertyDescriptors(fresh)).filter(([key]) => !Object.hasOwn(state, key));
  return Object.defineProperties(state, Object.fromEntries(missing));
}

function createContext({ deps, changed, carried }: { deps: PillDeps; changed: () => void; carried?: PillCarry }) {
  // Who does what follows from a change: this controller, or the newer one it was handed over to
  const relay = { follow };
  // The card, the conversation and the microphone hang together, so they share one turn
  const turn = createTurn({ follow: () => relay.follow() });

  const context: PillContext = {
    state: carried ? withNewFields(carried.state) : createPillState(),
    deps,
    captions:
      carried?.captions ??
      createCaptionLog({
        onChange: turn.changed,
        onLinkAdded(link) {
          deps.log(`link: ${link.uri}`);
          void titleUntitled(link);
        }
      }),
    changed: turn.changed,
    inOneTurn: turn.run
  };
  carried?.follow(turn.changed);

  // Follows the state, whatever changed it
  function follow() {
    followFlow(context);
    followCards(context);
    followTones(context);
    changed();
  }

  // A link Gemini gave only as a URL is titled by its address until the page's own title is read
  async function titleUntitled(link: PillLink) {
    const isTitled = !isUntitledLink(link) || link.isSearch;
    if (isTitled) {
      return;
    }

    const title = await deps.pageTitle(link.uri);
    if (title !== undefined) {
      context.captions.retitle({
        id: link.id,
        title
      });
    }
  }

  return {
    context,
    handOver() {
      return {
        state: context.state,
        captions: context.captions,
        follow(next: () => void) {
          relay.follow = next;
        },
        takeBack() {
          relay.follow = follow;
        }
      } satisfies PillCarry;
    }
  };
}

// A microphone or speaker plugged in or out shows in the menu's list right away, also while the menu is open
function onPeripheralChanged({ context, kind }: { context: PillContext; kind: PeripheralKind }) {
  context.deps.log(`devices: a ${kind} came or went`);

  if (kind === PeripheralKind.CAMERA) {
    return;
  }

  refreshDevices({
    context,
    kind
  });
}

// Subscribes every watch. One that fails to subscribe (a port the running app doesn't have yet, after a
// hot swap) lets go of the ones already taken, as the update events take one listener only and a leftover
// would fail every later swap.
function startWatching(context: PillContext) {
  const taken: (() => void)[] = [];
  try {
    return subscribeAll({
      context,
      taken
    });
  } catch (error) {
    for (const stop of taken) {
      stop();
    }

    throw error;
  }
}

function subscribeAll({ context, taken }: { context: PillContext; taken: (() => void)[] }) {
  const { deps, state, changed } = context;
  function watch<Stop extends () => void>(stop: Stop) {
    taken.push(stop);
    return stop;
  }

  const stops = [
    watch(
      deps.google.onSignedIn(account =>
        onSignedIn({
          context,
          account
        })
      )
    ),
    watch(deps.google.onSignInClosed(() => onSignInClosed(context))),
    watch(deps.updates.onReadyChanged(changed)),
    watch(deps.displays.onChanged(() => onDisplaysChanged(context))),
    watch(
      deps.peripherals.onChanged(kind =>
        onPeripheralChanged({
          context,
          kind
        })
      )
    ),
    watch(deps.updates.watch())
  ];
  deps.microphones.select(deps.settings.microphoneId);
  deps.speakers.select(deps.settings.speakerId);
  state.displays = deps.displays.all();
  changed();
  return stops;
}

// Googlebook's Live UI on Windows, minus the drawing: the session behind the pill and the caption
// card above it. It owns every piece of state and all the logic, and shows it as one validated
// `PillView` for the Svelte window, which sends back `PillAction`s.
export function createPillController(deps: PillDeps) {
  return buildPillController({ deps });
}

// A controller that takes over from the one `carried` was handed over by (a dev hot swap), so a
// conversation in progress goes on
export function takeOverPillController({ deps, carried }: { deps: PillDeps; carried: PillCarry }) {
  return buildPillController({
    deps,
    carried
  });
}

function buildPillController({ deps, carried }: { deps: PillDeps; carried?: PillCarry }) {
  const { flush, changed, subscribe } = createViewPublisher({
    log: deps.log,
    build: () => buildView(context)
  });
  const made = createContext({
    deps,
    changed,
    ...(carried && {
      carried
    })
  });
  const { context } = made;
  const { state } = context;
  const watching = { stops: startWatching(context) };

  return {
    get isRunning() {
      return state.conversation !== undefined;
    },
    subscribe,
    view() {
      return flush();
    },
    flush,
    onTrigger(trigger: KeyTrigger) {
      return handleTrigger({
        context,
        trigger
      });
    },
    startOn(monitor: Monitor) {
      return startConversation({
        context,
        monitor
      });
    },
    async apply(action: PillAction) {
      await applyAction({
        context,
        action
      });
      flush();
    },
    handOver: () => made.handOver(),
    dispose() {
      for (const stop of watching.stops) {
        stop();
      }

      watching.stops = [];
    },
    // Watches again after a dispose, when the controller meant to replace it failed to build
    resume() {
      watching.stops = startWatching(context);
    }
  };
}

export type PillController = ReturnType<typeof createPillController>;
