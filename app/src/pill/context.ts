import { REST_GLOW } from "@gemini-live/protocol/view";
import type { PillCameraProblem, PillGlow, PillNamed } from "@gemini-live/protocol/view";

import type { LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { CaptionLog } from "@/pill/captions/caption-log.ts";
import type { Card } from "@/pill/flow/flow.ts";
import { NO_CARD } from "@/pill/flow/flow.ts";
import type { PillDeps } from "@/pill/ports.ts";
import type { Mic } from "@/pill/session/state/mic.ts";
import { OPEN_MIC } from "@/pill/session/state/mic.ts";
import type { Session } from "@/pill/session/state/session.ts";
import { engineOf, FIRST_SESSION } from "@/pill/session/state/session.ts";

// Every piece of the pill's state; the controller's concerns read and write it, nothing else holds it
export interface PillState {
  // The conversation, from being brought up to being put away. Only `moveSession` changes it
  // (session/state/session.ts says how)
  session: Session;
  // The engine that runs, read from the session
  readonly conversation: LiveEngine | undefined;
  // Settles once the conversation last let go of is gone
  conversationGone: Promise<void>;
  // Only `moveMic` changes it (session/state/mic.ts says how)
  mic: Mic;
  // A tone said that Gemini hears the person, and none yet that it stopped. Only `followTones` changes it
  isToldOfListening: boolean;
  pillMonitor: Monitor | undefined;
  displays: readonly Monitor[];
  microphones: readonly PillNamed[];
  speakers: readonly PillNamed[];
  glow: PillGlow;
  // The card that has the transcript's place. Only `dispatch` changes it (flow/flow.ts says how)
  card: Card;
  // Settles once the engine last chosen is saved
  engineSaved: Promise<void>;
  // Why the camera last failed to switch on, until it works or the note is closed
  cameraProblem: PillCameraProblem | null;
  isFocusable: boolean;
}

export interface PillContext {
  readonly state: PillState;
  readonly deps: PillDeps;
  readonly captions: CaptionLog;
  // Something in the state changed: what follows from it is done, at the end of the turn it is part of
  changed: () => void;
  // Makes several changes as one, so that nothing follows from them half made (lib/state/turn.ts). Only up
  // to the first await: what comes after it is a turn of its own
  inOneTurn: <Result>(change: () => Result) => Result;
}

export function createPillState() {
  const state: PillState = {
    session: FIRST_SESSION,
    get conversation() {
      return engineOf(this.session);
    },
    conversationGone: Promise.resolve(),
    mic: OPEN_MIC,
    isToldOfListening: false,
    pillMonitor: undefined,
    displays: [],
    microphones: [],
    speakers: [],
    glow: REST_GLOW,
    card: NO_CARD,
    engineSaved: Promise.resolve(),
    cameraProblem: null,
    isFocusable: false
  };
  return state;
}

// An engine's events and results only count while it is still the conversation
export function isCurrent({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  return context.state.conversation === engine;
}

// Someone is signed in: the app remembers who, until they disconnect or Google ends it
export function hasSignedIn({ deps }: PillContext) {
  return deps.settings.googleAccount !== null;
}

// Slow work carries on after the action is answered; a failure is logged, never unhandled
export function runInBackground({
  context,
  task,
  name
}: {
  context: PillContext;
  task: Promise<unknown>;
  name: string;
}) {
  task.catch((error: unknown) => {
    context.deps.log(`${name} failed: ${errorMessage(error)}`);
  });
}
