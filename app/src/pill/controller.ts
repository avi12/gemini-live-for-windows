import { isUntitledLink } from "@gemini-live/protocol/view";
import type { PillAction, PillLink } from "@gemini-live/protocol/view";

import type { Monitor } from "@/contracts/monitor.ts";
import { PeripheralKind } from "@/contracts/peripheral.ts";
import type { KeyTrigger } from "@/core/instance/key-trigger.ts";
import { applyAction } from "@/pill/actions/apply-action.ts";
import { createCaptionLog } from "@/pill/captions/caption-log.ts";
import type { CaptionLog } from "@/pill/captions/caption-log.ts";
import { createPillState, runInBackground } from "@/pill/context.ts";
import type { PillContext, PillState } from "@/pill/context.ts";
import { onDisplaysChanged } from "@/pill/menus/displays.ts";
import { onExtensionLinkChanged } from "@/pill/menus/extension-link.ts";
import { refreshMicrophones } from "@/pill/menus/microphones.ts";
import { onChromiumChanged, onSignedIn } from "@/pill/menus/setup-panels.ts";
import type { PillDeps } from "@/pill/ports.ts";
import { startConversation } from "@/pill/session/conversation.ts";
import { handleTrigger } from "@/pill/session/key-trigger.ts";
import { buildView } from "@/pill/view/view-builder.ts";
import { createViewPublisher } from "@/pill/view/view-publisher.ts";

// What a rebuilt controller takes over from the one before it (a dev hot swap): the state with the
// conversation in it, the captions, and where the older controller's changes now go
export interface PillCarry {
  readonly state: PillState;
  readonly captions: CaptionLog;
  // Sends the older controller's changes (its engine's events, its captions) to the newer one's view
  follow(changed: () => void): void;
  // Keeps the changes with the older controller after all, when its successor failed to build
  takeBack(): void;
}

// State handed over by older code lacks the fields newer code added (a dev hot swap that adds one): they
// are filled in place with their starting values, as the older code's handlers still hold this object
function withNewFields(state: PillState) {
  const fresh = createPillState();
  for (const key of Object.keys(fresh)) {
    if (!Object.hasOwn(state, key)) {
      Object.defineProperty(state, key, {
        value: Object.getOwnPropertyDescriptor(fresh, key)?.value,
        writable: true,
        enumerable: true,
        configurable: true
      });
    }
  }

  return state;
}

function createContext({ deps, changed, carried }: { deps: PillDeps; changed: () => void; carried?: PillCarry }) {
  // Changes go wherever the controller that holds the view now is; a handed-over one follows its successor
  const relay = { changed };
  function relayChanged() {
    relay.changed();
  }

  const context: PillContext = {
    state: carried ? withNewFields(carried.state) : createPillState(),
    deps,
    captions:
      carried?.captions ??
      createCaptionLog({
        onChange: relayChanged,
        onLinkAdded(link) {
          deps.log(`link: ${link.uri}`);
          void titleUntitled(link);
        }
      }),
    changed: relayChanged
  };
  carried?.follow(relayChanged);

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
          relay.changed = next;
        },
        takeBack() {
          relay.changed = changed;
        }
      } satisfies PillCarry;
    }
  };
}

// A screen reader turning on or off reorders the extension's setup while it shows
function onScreenReaderChanged(context: PillContext) {
  context.state.isScreenReaderOn = context.deps.screenReader.isOn();
  context.changed();
}

// A microphone plugged in or out shows in the menu's list right away, also while the menu is open
function onPeripheralChanged({ context, kind }: { context: PillContext; kind: PeripheralKind }) {
  context.deps.log(`devices: a ${kind} came or went`);
  const isMicrophone = kind === PeripheralKind.MICROPHONE;
  if (!isMicrophone) {
    return;
  }

  runInBackground({
    context,
    task: refreshMicrophones(context),
    name: "listing microphones"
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
    watch(
      deps.google.onExtensionLinkChanged(isLinked =>
        onExtensionLinkChanged({
          context,
          isLinked
        })
      )
    ),
    watch(deps.updates.onReadyChanged(changed)),
    watch(deps.displays.onChanged(() => onDisplaysChanged(context))),
    watch(deps.screenReader.onChanged(() => onScreenReaderChanged(context))),
    watch(
      deps.peripherals.onChanged(kind =>
        onPeripheralChanged({
          context,
          kind
        })
      )
    ),
    watch(
      deps.chromium.onChanged(isInstalled =>
        onChromiumChanged({
          context,
          isInstalled
        })
      )
    ),
    watch(deps.updates.watch())
  ];
  runInBackground({
    context,
    task: deps.google.isExtensionLinked().then(isLinked => {
      state.isExtensionLinked = isLinked;
      changed();
    }),
    name: "asking whether the extension is linked"
  });
  deps.microphones.select(deps.settings.microphoneId);
  state.displays = deps.displays.all();
  state.isScreenReaderOn = deps.screenReader.isOn();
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
