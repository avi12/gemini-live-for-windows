import { EngineKind, PillActionKind } from "@gemini-live/protocol/view";
import type { PillAction } from "@gemini-live/protocol/view";

import { PeripheralKind } from "@/contracts/peripheral.ts";
import { createQueue } from "@/lib/state/queue.ts";
import type { PillContext } from "@/pill/context.ts";
import { dispatch } from "@/pill/flow/dispatch.ts";
import type { FlowEvent } from "@/pill/flow/flow.ts";
import { FlowEventKind } from "@/pill/flow/flow.ts";
import { chooseDevice, refreshAudioDevices } from "@/pill/menus/audio-devices.ts";
import { checkKeyAsTyped, submitKey } from "@/pill/menus/connect/key-check.ts";
import { openSignInSteps, signInGoogle } from "@/pill/menus/connect/setup-panels.ts";
import { disconnectGoogle } from "@/pill/menus/connect/use-google-engine.ts";

// There is one clipboard, and each copy is a program of its own that takes its time to start: in turn, so
// what was copied last is what stays on it
const copies = createQueue();

// The connect card's presses that only move the flow on
function connectEventOf(action: PillAction) {
  switch (action.kind) {
    case PillActionKind.SET_ENGINE:
      return {
        kind: FlowEventKind.PICK_ENGINE,
        engine: action.engine
      };
    case PillActionKind.CONTINUE_WITH_GOOGLE:
      return {
        kind: FlowEventKind.PICK_ENGINE,
        engine: EngineKind.GOOGLE
      };
    case PillActionKind.ASK_FOR_KEY:
      return { kind: FlowEventKind.OPEN_KEY };
    // Back to the choices
    case PillActionKind.CANCEL_KEY:
    case PillActionKind.CANCEL_SIGN_IN:
      return { kind: FlowEventKind.CLOSE_STEPS };
    case PillActionKind.OPEN_CONNECTION:
      return { kind: FlowEventKind.OPEN_WAYS };
    case PillActionKind.CLOSE_CONNECTION:
      return { kind: FlowEventKind.LEAVE_WAYS };
    default:
      return undefined;
  }
}

export function applyConnectAction({ context, action }: { context: PillContext; action: PillAction }) {
  const event: FlowEvent | undefined = connectEventOf(action);
  if (!event) {
    return false;
  }

  dispatch({
    context,
    event
  });
  return true;
}

// What the person feeds in: the microphone and speaker, the API key, the sign-in, a link or text to copy
export async function applyInputAction({ context, action }: { context: PillContext; action: PillAction }) {
  switch (action.kind) {
    case PillActionKind.SET_MICROPHONE:
      await chooseDevice({
        context,
        kind: PeripheralKind.MICROPHONE,
        id: action.microphoneId
      });
      return true;
    case PillActionKind.SET_SPEAKER:
      await chooseDevice({
        context,
        kind: PeripheralKind.SPEAKER,
        id: action.speakerId
      });
      return true;
    case PillActionKind.REFRESH_AUDIO_DEVICES:
      refreshAudioDevices(context);
      return true;
    case PillActionKind.SUBMIT_KEY:
      await submitKey({
        context,
        key: action.key
      });
      return true;
    case PillActionKind.CHECK_KEY:
      await checkKeyAsTyped({
        context,
        key: action.key
      });
      return true;
    case PillActionKind.OPEN_SIGN_IN_STEPS:
      openSignInSteps(context);
      return true;
    case PillActionKind.SIGN_IN_GOOGLE:
      signInGoogle(context);
      return true;
    case PillActionKind.DISCONNECT_GOOGLE:
      await disconnectGoogle(context);
      return true;
    case PillActionKind.OPEN_LINK:
      context.deps.log(`open link: ${action.uri}`);
      context.deps.openExternal(new URL(action.uri).href);
      return true;
    case PillActionKind.COPY_TEXT:
      await copies.run(() => context.deps.copyText(action.text));
      return true;
    default:
      return false;
  }
}
