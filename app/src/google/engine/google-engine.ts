import { type LiveEvent, LiveEventKind, LiveStatus } from "@/contracts/live-engine.ts";
import { createDetours, createSpeechRecord } from "@/google/detours/detours.ts";
import { createHomeToolRunner } from "@/google/detours/home-tool.ts";
import { createIntentTriggers } from "@/google/detours/intent-triggers.ts";
import { createReplyHush } from "@/google/detours/reply-hush.ts";
import { type GlicHostEvent, GlicHostEventKind } from "@/google/glic/glic-events.ts";
import type { GlicHost } from "@/google/glic/glic-host.ts";
import type { HomeHost } from "@/google/home/home-host.ts";
import type { Logger } from "@/google/ports.ts";
import type { SharedView } from "@/google/shared-view.ts";
import { createEmitter } from "@/lib/emitter.ts";

import { createLiveEngine } from "./google-live-engine.ts";
import { createLiveEventSink, type LiveEventSink } from "./live-event-sink.ts";

function routeHostEvent({
  event,
  sink,
  onCaption,
  onExtensionNeeded
}: {
  event: GlicHostEvent;
  sink: LiveEventSink;
  onCaption: (caption: Extract<GlicHostEvent, { kind: typeof GlicHostEventKind.CAPTION }>) => void;
  onExtensionNeeded: (isNeeded: boolean) => void;
}) {
  const isState = event.kind === GlicHostEventKind.STATE;
  if (isState) {
    sink.status(event.isListening ? LiveStatus.LISTENING : LiveStatus.RESUMING);
    return;
  }

  const isCaption = event.kind === GlicHostEventKind.CAPTION;
  if (isCaption) {
    onCaption(event);
    return;
  }

  const isLevel = event.kind === GlicHostEventKind.LEVEL;
  if (isLevel) {
    sink.emit({
      kind: LiveEventKind.LEVEL,
      rms: event.rms,
      isUser: event.isUser
    });
    return;
  }

  const isNotice = event.kind === GlicHostEventKind.NOTICE;
  if (isNotice) {
    sink.status(event.notice);
    return;
  }

  const isFailure = event.kind === GlicHostEventKind.FAILED;
  if (isFailure) {
    sink.emit({
      kind: LiveEventKind.ENDED,
      reason: event.message
    });
    return;
  }

  onExtensionNeeded(event.isNeeded);
}

// The Google-account engine: one Live session on the long-lived glic host. Gemini's own client
// does the audio; its levels are read off the page; captions arrive as whole utterances.
export function createGoogleEngine({
  host,
  home,
  view,
  log,
  now
}: {
  host: Pick<
    GlicHost,
    "onEvent" | "start" | "stop" | "setMuted" | "runAction" | "isActive" | "hushVoice" | "handleTools"
  >;
  home: Pick<HomeHost, "setLights">;
  view: SharedView;
  log: Logger;
  now: () => number;
}) {
  const events = createEmitter<LiveEvent>();
  const extensionNeeded = createEmitter<boolean>();
  const sink = createLiveEventSink(events.emit);
  const speech = createSpeechRecord();
  const hush = createReplyHush({ host });
  const detours = createDetours({
    host,
    home,
    view,
    log,
    now,
    sink,
    speech
  });
  const triggers = createIntentTriggers({
    detours,
    speech,
    sink,
    hush,
    now
  });
  const runHomeTool = createHomeToolRunner({
    switchLights: detours.lightsTool,
    lastUserUtterance: () => speech.lastUserUtterance
  });
  // Live called a Home tool: Gemini now hears the real outcome, so its voice may speak again
  const unhandleTools = host.handleTools(call => {
    hush.end();
    return runHomeTool(call);
  });
  const unsubscribeHost = host.onEvent(event =>
    routeHostEvent({
      event,
      sink,
      onCaption: triggers.onCaption,
      onExtensionNeeded: extensionNeeded.emit
    })
  );
  return createLiveEngine({
    host,
    view,
    events,
    extensionNeeded,
    dispose() {
      triggers.dispose();
      unhandleTools();
      unsubscribeHost();
    }
  });
}
