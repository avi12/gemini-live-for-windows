import { REST_GLOW } from "@gemini-live/protocol/view";
import type { PillCameraProblem, PillGlow, PillNamed, PillVoicePicker } from "@gemini-live/protocol/view";

import type { LiveEngine } from "@/contracts/live-engine.ts";
import type { Monitor } from "@/contracts/monitor.ts";
import { errorMessage } from "@/lib/error-message.ts";
import type { CaptionLog } from "@/pill/captions/caption-log.ts";
import type { PillDeps } from "@/pill/ports.ts";

// Every piece of the pill's state; the controller's concerns read and write it, nothing else holds it
export interface PillState {
  conversation: LiveEngine | undefined;
  pillMonitor: Monitor | undefined;
  displays: readonly Monitor[];
  microphones: readonly PillNamed[];
  glow: PillGlow;
  status: string;
  statusDetail: string;
  isShown: boolean;
  isMuted: boolean;
  isExtensionNeeded: boolean;
  // The connect card was opened by the person (not because a session is missing), so it can be left
  isConnectionOpenedByUser: boolean;
  // The browser extension is linked to the app, as the Google side last said
  isExtensionLinked: boolean;
  // The extension folder to drag, once the setup steps are showing
  extensionFolder: string | null;
  isScreenReaderOn: boolean;
  // No Chromium browser to add the extension to, as the browser watch last found
  isChromiumMissing: boolean;
  // Why the camera last failed to switch on, until it works or the note is closed
  cameraProblem: PillCameraProblem | null;
  voicePicker: PillVoicePicker | null;
  isKeyPromptShown: boolean;
  // The key given is being checked with Gemini Live, and the box waits for the answer
  isCheckingKey: boolean;
  // Gemini Live took the key last checked
  isKeyAccepted: boolean;
  // Counts the checks started, so an answer to an older one is passed over
  keyCheckNumber: number;
  // Why the key last given was not taken, until it is changed or the prompt closes
  keyError: string | null;
  // The Google sign-in window is open and the connect card waits for it
  isSigningIn: boolean;
  // Someone signed in and the step waits for them to continue, whether or not Google said who
  isSignInDone: boolean;
  isFocusable: boolean;
}

export interface PillContext {
  readonly state: PillState;
  readonly deps: PillDeps;
  readonly captions: CaptionLog;
  changed: () => void;
}

export function createPillState() {
  const state: PillState = {
    conversation: undefined,
    pillMonitor: undefined,
    displays: [],
    microphones: [],
    glow: REST_GLOW,
    status: "",
    statusDetail: "",
    isShown: false,
    isMuted: false,
    isExtensionNeeded: false,
    isConnectionOpenedByUser: false,
    isExtensionLinked: false,
    extensionFolder: null,
    isScreenReaderOn: false,
    isChromiumMissing: false,
    cameraProblem: null,
    voicePicker: null,
    isKeyPromptShown: false,
    isCheckingKey: false,
    isKeyAccepted: false,
    keyCheckNumber: 0,
    keyError: null,
    isSigningIn: false,
    isSignInDone: false,
    isFocusable: false
  };
  return state;
}

// An engine's events and results only count while it is still the conversation
export function isCurrent({ context, engine }: { context: PillContext; engine: LiveEngine }) {
  return context.state.conversation === engine;
}

// Someone is signed in: who just finished signing in, or who the app remembers from before
export function hasSignedIn({ state, deps }: PillContext) {
  return state.isSignInDone || deps.settings.googleAccount !== null;
}

// The sign-in step has someone signed in to continue with. The one answer the step, its view and the
// session's arrival all read.
export function isSignInDone(context: PillContext) {
  return context.state.isSigningIn && hasSignedIn(context);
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
