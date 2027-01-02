import { SIGN_IN_ENDED_WORDS } from "@/anonymous/failure-words.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import type { PillContext } from "@/pill/context.ts";
import { hasSignedIn } from "@/pill/context.ts";
import type { Card } from "@/pill/flow/flow.ts";
import { CardKind, isConnectCard, SignInNotice } from "@/pill/flow/flow.ts";
import { KeyCheckKind } from "@/pill/flow/key-card.ts";
import { activeMethodOf } from "@/pill/menus/connect/connect-ways.ts";
import { SIGN_IN_WINDOW_PROBLEM } from "@/pill/menus/connect/setup-panels.ts";
import { describeUpdate } from "@/pill/menus/update-menu.ts";
import { isCardOpen, isKeyboardTaken } from "@/pill/session/session-state.ts";
import { isMicShut } from "@/pill/session/state/mic.ts";
import { SessionKind, wordsOf } from "@/pill/session/state/session.ts";

// A display as the pill's view carries it
export function displayView(monitor: Monitor) {
  return {
    id: monitor.deviceName,
    index: monitor.index,
    isPrimary: monitor.isPrimary,
    refreshRateHertz: monitor.refreshRateHertz,
    x: monitor.x,
    y: monitor.y,
    width: monitor.width,
    height: monitor.height,
    workRight: monitor.workRight,
    workBottom: monitor.workBottom
  };
}

// The voice card as the view carries it; null while another card, or none, is up
function voicePickerOf(card: Card) {
  if (card.kind !== CardKind.VOICES) {
    return null;
  }

  const { sample, ...list } = card.list;
  return {
    ...list,
    playing: sample?.voice ?? null,
    isAdding: card.isAdding,
    isTrial: card.trialOver !== null
  };
}

// What the key card says about the key in its box; nothing while another card, or none, is up
function keyAnswerOf(card: Card) {
  const check = card.kind === CardKind.KEY ? card.check : null;
  return {
    isCheckingKey: check?.kind === KeyCheckKind.CHECKING,
    isKeyAccepted: check?.kind === KeyCheckKind.ACCEPTED,
    keyError: check?.kind === KeyCheckKind.REFUSED ? check.problem : null
  };
}

// What the sign-in step says about the window it asked for
function signInProblemOf(card: Card) {
  if (card.kind !== CardKind.SIGN_IN) {
    return null;
  }

  switch (card.notice) {
    case SignInNotice.WINDOW_FAILED:
      return SIGN_IN_WINDOW_PROBLEM;
    case SignInNotice.ENDED:
      return SIGN_IN_ENDED_WORDS;
    default:
      return null;
  }
}

// The whole pill as one snapshot for the Svelte window; nothing in it is stored twice
export function buildView(context: PillContext) {
  const { state, deps, captions } = context;
  const { card, session } = state;
  const { status, detail: statusDetail } = wordsOf(session);
  const shared = state.conversation?.monitor;
  return {
    status,
    statusDetail,
    isMuted: isMicShut(state.mic),
    isMicLocked: isCardOpen(state),
    lines: [...captions.lines],
    links: [...captions.links],
    displays: state.displays.map(displayView),
    pillDisplay: state.pillMonitor?.deviceName ?? null,
    sharedDisplay: shared?.deviceName ?? null,
    isConnectionOpen: isConnectCard(card),
    isKeyPromptShown: card.kind === CardKind.KEY,
    ...keyAnswerOf(card),
    isSigningIn: card.kind === CardKind.SIGN_IN,
    signInProblem: signInProblemOf(card),
    isSignedIn: hasSignedIn(context),
    canLeaveConnection: isConnectCard(card) && card.isByPerson,
    googleAccount: deps.settings.googleAccount,
    activeMethod: activeMethodOf(context),
    engine: deps.settings.engine,
    microphones: [...state.microphones],
    microphoneId: deps.settings.microphoneId,
    speakers: [...state.speakers],
    speakerId: deps.settings.speakerId,
    isCameraShared: state.conversation?.isCameraShared ?? false,
    cameraProblem: state.cameraProblem,
    voicePicker: voicePickerOf(card),
    update: describeUpdate(context),
    glow: state.glow,
    isShown: session.kind !== SessionKind.AWAY,
    isFocusable: isKeyboardTaken(state)
  };
}
