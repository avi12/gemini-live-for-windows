// Injected at document-start into gemini.google.com/glic inside our WebView2 (bundled to
// glic_bridge.js by build.mjs).
//
// Ported from agentic-gaming-assistant/src-tauri/bridges/gemini_voice_bridge.ts (RE notes in that
// repo: reverse-engineering/gemini/GLIC-FINDINGS.md). "Glic" is Gemini in Chrome: the real, signed-in
// gemini.google.com/glic web app, which runs the WHOLE Live loop itself - mic via getUserMedia (with
// Chromium's echo canceller), the Live session to geminiweb-pa.../v1/processSession, Gemini's native
// voice out. We hand it the "host" object Chrome normally would (host/glic_host.ts), whose getters
// include the viewport screenshots Live pulls while sharing, which we fetch from the C# side
// (ScreenGrabber).
//
// Wire to C#: the typed messenger (GlicProtocolMap in glic_protocol.ts) over chrome.webview. The page
// reports to GlicHost and asks it for frames and screen text; GlicHost sends the session commands.
//
// This file installs the parts in a fixed order, before Glic's own scripts run: page visibility,
// the tones, the microphone, the host and its bootstrap, then the Live wire tap. Live control - the
// session's state and the start, keep-alive and stop - is live/live_control.ts, and the commands
// from C# go to it.
//
// Injected again into a running page (a hot swap in dev), it first undoes the bridge before it and
// takes over its state (glic_handover.ts), so the Live session carries on without a reload.

import { installBootstrap } from "@/glic/host/bootstrap";
import { createGlicHost } from "@/glic/host/glic_host";
import { appReports } from "@/glic/live/app_reports";
import { createLiveControl } from "@/glic/live/live_control";
import { muteTones } from "@/glic/live/tone_gate";
import { installDesktopMic } from "@/glic/mic/desktop_mic";
import { keepPageVisible, pageSays, Phrase } from "@/glic/page/glic_page";
import { submitAndRead } from "@/glic/page/text_action";
import { readCaptions } from "@/glic/transcript/captions";
import { tapLiveTranscript } from "@/glic/transcript/live_wire";
import { transcriptRelay } from "@/glic/transcript/transcript";
import type { Installation } from "@/shared/installation";
import { BridgeKind, takeOverPage } from "@/shared/page_bridge";
import { connectToApp } from "@/shared/webview_transport";

import { type GlicHandover, readGlicHandover } from "./glic_handover";
import {
  ErrorMessage,
  GlicMessage,
  type GlicProtocolMap,
  microphoneIdSchema,
  mutedSchema,
  pictureReplySchema,
  screenViewReplySchema,
  State
} from "./glic_protocol";

const REQUEST_TIMEOUT_MS = 3000;
const UNAVAILABLE_POLL_MS = 500;

/** Installs every part on the page; what it would hand a newer bridge. */
function installGlicBridge({ installation, handover }: { installation: Installation; handover: GlicHandover }) {
  const app = connectToApp<GlicProtocolMap>({
    installation,
    timeoutMs: REQUEST_TIMEOUT_MS
  });
  const reports = appReports(app);

  /** The stale-session page was seen and reported; nothing will start until a reload. */
  let isUnavailableReported = handover.isUnavailableReported ?? false;

  // ===========================================================================
  // Patches that must be in place before Glic's scripts run. The parts that ask whether Live is
  // running read it from `live`, created below; none of them asks before Glic's scripts run.
  // ===========================================================================

  keepPageVisible(installation);
  const tones = muteTones({
    installation,
    handover: handover.tones
  });

  const mic = installDesktopMic({
    installation,
    reopen: () => live.reopenMic(),
    handover: handover.mic
  });

  const glic = createGlicHost({
    session: {
      isActive: () => live.isActive(),
      capture: () =>
        app
          .sendMessage(GlicMessage.CAPTURE)
          .then(reply => pictureReplySchema.parse(reply))
          .catch(() => null),
      read: () =>
        app
          .sendMessage(GlicMessage.READ)
          .then(reply => screenViewReplySchema.parse(reply))
          .catch(() => null),
      onClosePanel: () => reports.state(State.IDLE)
    },
    handover: handover.host
  });

  const boot = installBootstrap({
    installation,
    host: glic.host,
    events: {
      onBooted: () => reports.booted(),
      onFailed: () => reports.startFailure(ErrorMessage.PAGE_DID_NOT_START)
    },
    handover: handover.boot
  });
  // A stale Google session still loads /glic and even adopts our host, but then shows "Gemini isn't
  // available right now" (its cookie rotation 401s). Report it so the host can offer a fresh sign-in.
  if (!isUnavailableReported) {
    const watching = installation.repeat({
      milliseconds: UNAVAILABLE_POLL_MS,
      callback() {
        if (!pageSays(Phrase.UNAVAILABLE)) {
          return;
        }

        watching.stop();
        isUnavailableReported = true;
        reports.error(ErrorMessage.UNAVAILABLE);
      }
    });
  }

  const transcript = transcriptRelay({
    send: line => reports.transcript(line),
    handover: handover.transcript
  });
  const wire = tapLiveTranscript({
    installation,
    relay(index, utterance) {
      if (live.isActive()) {
        transcript.relay(index, utterance);
      }
    },
    handover: handover.wire
  });

  /** The caption scrape, only while the wire has carried no transcript. */
  function pumpCaptions() {
    if (wire.seen()) {
      return;
    }

    for (const [index, utterance] of readCaptions().entries()) {
      transcript.relay(index, utterance);
    }
  }

  const live = createLiveControl({
    reports,
    refreshScreen: now => glic.refreshScreen(now),
    pumpCaptions,
    wire,
    transcript,
    tryBootstrap: boot.tryBootstrap,
    tones,
    isUnavailableReported: () => isUnavailableReported,
    installation,
    handover: handover.live
  });

  // ===========================================================================
  // Commands from GlicHost.
  // ===========================================================================

  app.onMessage(GlicMessage.START, () => live.startCommand());
  app.onMessage(GlicMessage.STOP, () => live.stopCommand());
  app.onMessage(GlicMessage.SET_MUTED, ({ data }) => mic.setMuted(mutedSchema.parse(data)));
  app.onMessage(GlicMessage.LIST_MICS, () => mic.listMics());
  app.onMessage(GlicMessage.SET_MIC, ({ data }) => mic.setMic(microphoneIdSchema.parse(data)));
  app.onMessage(GlicMessage.BEGIN_ACTION, () => live.beginAction());
  app.onMessage(GlicMessage.SUBMIT_AND_READ, () => submitAndRead());

  return () => ({
    tones: tones.handOver(),
    mic: mic.handOver(),
    host: glic.handOver(),
    boot: boot.handOver(),
    wire: wire.handOver(),
    transcript: transcript.handOver(),
    live: live.handOver(),
    isUnavailableReported
  });
}

const page = takeOverPage(BridgeKind.GLIC);
if (page) {
  page.publish(
    installGlicBridge({
      installation: page.installation,
      handover: readGlicHandover(page.handover)
    })
  );
}
