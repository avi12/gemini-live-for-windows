import { PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import { EngineKind } from "@/contracts/live-engine.ts";
import { errorMessage } from "@/lib/error-message.ts";
import { createInFlight } from "@/lib/state/in-flight.ts";
import type { PillContext } from "@/pill/context.ts";
import { runInBackground } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import { CardKind, engineToRun, FlowEventKind } from "@/pill/flow/flow.ts";
import type { VoiceList } from "@/pill/flow/voice-list.ts";
import { checkSavedSignIn } from "@/pill/menus/connect/saved-sign-in.ts";
import { openSignInWindow } from "@/pill/menus/connect/setup-panels.ts";
import { SessionKind } from "@/pill/session/state/session.ts";

const REFRESHING = "refreshing voices";

// The list on the voice card; undefined while the card is not up
function listOnCard({ state }: PillContext) {
  return state.card.kind === CardKind.VOICES ? state.card.list : undefined;
}

// The pill was put away, by the key or for good
function isPutAway({ state }: PillContext) {
  return state.session.kind === SessionKind.AWAY;
}

// Runs one step on the voice card's list; a failure is said on the card rather than lost, unless the card
// has gone on to another list
function onList({
  context,
  list,
  task,
  name
}: {
  context: PillContext;
  list: VoiceList;
  task: () => Promise<void>;
  name: string;
}) {
  async function run() {
    try {
      await task();
    } catch (error) {
      context.deps.log(`${name} failed: ${errorMessage(error)}`);
      list.problem = errorMessage(error);
    }

    context.changed();
  }

  runInBackground({
    context,
    task: run(),
    name
  });
}

// Fills the list just put on the card with the voices of what Live runs on for it
function fillList(context: PillContext) {
  const { state, deps } = context;
  const list = listOnCard(context);
  if (!list) {
    return;
  }

  const engine = engineToRun({
    card: state.card,
    engine: deps.settings.engine
  });
  onList({
    context,
    list,
    name: "listing voices",
    async task() {
      const { choices, isOutdated } = await deps.voices.list({ isOnAccount: engine === EngineKind.GOOGLE });
      // A late answer fills its own list only, which is a new one each time the card opens
      Object.assign(list, choices);
      list.shown = choices.current;

      const isRefreshDue = isOutdated && listOnCard(context) === list;
      if (isRefreshDue) {
        runInBackground({
          context,
          task: refreshOf({
            context,
            list
          }),
          name: REFRESHING
        });
      }
    }
  });
}

function openVoices(context: PillContext) {
  dispatch({
    context,
    event: {
      kind: FlowEventKind.OPEN_VOICES
    }
  });
  fillList(context);
}

// The voice card goes on with the account's voices. Google may take its time, and the pill be put away
// meanwhile: what goes with it then goes now, or the trial would take the next conversation with it
export function showAccountVoices(context: PillContext) {
  dispatch({
    context,
    event: {
      kind: FlowEventKind.ACCOUNT_FOUND
    }
  });

  if (isPutAway(context)) {
    dispatch({
      context,
      event: {
        kind: FlowEventKind.END
      }
    });
  }

  fillList(context);
}

// Asks Google for the voices again with the list still up, keeping the voice marked
async function refill({ context, list }: { context: PillContext; list: VoiceList }) {
  list.isRefreshing = true;
  context.changed();
  try {
    const choices = await context.deps.voices.refetch();
    if (choices) {
      const isStillOffered = choices.voices.some(({ name }) => name === list.shown);
      Object.assign(list, choices);
      list.shown = isStillOffered ? list.shown : choices.current;
    }
  } finally {
    list.isRefreshing = false;
    context.changed();
  }
}

// One refresh of a list at a time, whoever asks for it meanwhile. How it ends is for each of them to say
const refreshes = new WeakMap<VoiceList, ReturnType<typeof createInFlight<void>>>();

function refreshOf({ context, list }: { context: PillContext; list: VoiceList }) {
  const refresh =
    refreshes.get(list) ??
    createInFlight(() =>
      refill({
        context,
        list
      })
    );
  refreshes.set(list, refresh);
  return refresh.ask();
}

// The person asks, and is told when it fails. The card that asks by itself keeps that to the log: its
// list is as good as it was
function refreshAsAsked(context: PillContext) {
  const list = listOnCard(context);
  const isFilled = list !== undefined && list.voices.length > 0;
  if (!isFilled) {
    return;
  }

  list.problem = null;
  onList({
    context,
    list,
    name: REFRESHING,
    task: () =>
      refreshOf({
        context,
        list
      })
  });
}

// Plays a voice's sample, leaving the marked voice as it is; the card shows it playing until the page
// answers, which it does once the sample has fallen silent
function previewVoice({ context, voice }: { context: PillContext; voice: string }) {
  const list = listOnCard(context);
  if (!list) {
    return;
  }

  const sample = { voice };
  list.problem = null;
  list.sample = sample;
  context.changed();
  onList({
    context,
    list,
    name: "previewing a voice",
    async task() {
      try {
        await context.deps.voices.preview(voice);
      } finally {
        // A later press may have started another sample, of this voice too
        if (list.sample === sample) {
          list.sample = null;
        }
      }
    }
  });
}

// Marks a voice on the card and plays its sample, as the app's picker does; Confirm keeps it
function selectVoice({ context, voice }: { context: PillContext; voice: string }) {
  const list = listOnCard(context);
  if (!list) {
    return;
  }

  list.shown = voice;
  previewVoice({
    context,
    voice
  });
}

// The voice is chosen first: what follows from the card closing starts on it. A press that lands once the
// card is gone keeps nothing, as Live may not have that voice without the trial that went with the card
function useVoice({ context, voice }: { context: PillContext; voice: string }) {
  if (!listOnCard(context)) {
    return;
  }

  async function keep() {
    await context.deps.voices.use(voice);
    context.deps.log(`voice -> ${voice}`);
  }

  runInBackground({
    context,
    task: keep(),
    name: "changing the voice"
  });
  dispatch({
    context,
    event: {
      kind: FlowEventKind.KEEP_VOICE,
      voice
    }
  });
}

// "Add more voices": a Google account has more of them. The one signed in before is used if Google still
// takes it, or else whoever signs in in the window this opens. The card stays up, silent, meanwhile.
function addVoices(context: PillContext) {
  const { deps } = context;
  const list = listOnCard(context);
  if (!list) {
    return;
  }

  list.problem = null;
  onList({
    context,
    list,
    name: "adding voices",
    async task() {
      await deps.voices.close();
      const isReady = await checkSavedSignIn(context);
      // Closed while Google was asked, or a second press has the account's list up already
      if (listOnCard(context) !== list) {
        return;
      }

      if (isReady) {
        showAccountVoices(context);
        return;
      }

      // No window opens out of nowhere: they can ask again once the pill is back
      if (isPutAway(context)) {
        return;
      }

      dispatch({
        context,
        event: {
          kind: FlowEventKind.SIGN_IN_NEEDED
        }
      });
      await openSignInWindow(context);
    }
  });
}

// The voice card's presses
export function applyVoiceAction({ context, action }: { context: PillContext; action: PillAction }) {
  switch (action.kind) {
    case PillActionKind.OPEN_VOICES:
      openVoices(context);
      return true;
    case PillActionKind.ADD_VOICES:
      addVoices(context);
      return true;
    case PillActionKind.SELECT_VOICE:
      selectVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.PREVIEW_VOICE:
      previewVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.USE_VOICE:
      useVoice({
        context,
        voice: action.voice
      });
      return true;
    case PillActionKind.CLOSE_VOICES:
      dispatch({
        context,
        event: {
          kind: FlowEventKind.CLOSE_VOICES
        }
      });
      return true;
    case PillActionKind.REFRESH_VOICES:
      refreshAsAsked(context);
      return true;
    default:
      return false;
  }
}
