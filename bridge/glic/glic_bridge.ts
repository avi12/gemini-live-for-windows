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
// It is a page script (shared/page_script.ts): run again in a live page (a hot swap in dev), the
// earlier version stops and this one adopts its parts (glic_parts.ts), so the Live session carries
// on without a reload.
import { PageScriptName } from "@gemini-live/protocol/page-scripts";
import { z } from "@gemini-live/protocol/zod";

import { installBootstrap } from "@/glic/host/bootstrap";
import { createGlicHost } from "@/glic/host/glic_host";
import { appToolCalls } from "@/glic/host/tool_calls";
import { appReports } from "@/glic/live/app_reports";
import { reportLevels } from "@/glic/live/level_meter";
import { createLiveControl } from "@/glic/live/live_control";
import { enableFullDuplex } from "@/glic/live/live_flags";
import { watchPlayback } from "@/glic/live/playback_watch";
import { muteTones } from "@/glic/live/tone_gate";
import { gateVoice } from "@/glic/live/voice_gate";
import { installDesktopMic } from "@/glic/mic/desktop_mic";
import { keepPageVisible, pageSays, Phrase } from "@/glic/page/glic_page";
import { submitAndRead } from "@/glic/page/text_action";
import { closeVoices, listVoices, previewVoice, useVoice } from "@/glic/page/voice_picker";
import { readCaptions } from "@/glic/transcript/captions";
import { tapLiveTranscript } from "@/glic/transcript/live_wire";
import { transcriptRelay, type Utterance } from "@/glic/transcript/transcript";
import { type BridgeStart, guardedPart, installBridge } from "@/shared/page_script";
import { connectToApp } from "@/shared/webview_transport";

import { GlicPart } from "./glic_parts";
import {
  Direction,
  ErrorMessage,
  GlicMessage,
  type GlicProtocolMap,
  hushedSchema,
  microphoneIdSchema,
  mutedSchema,
  pictureReplySchema,
  State,
  voiceNameSchema
} from "./glic_protocol";

const REQUEST_TIMEOUT_MS = 3000;
const UNAVAILABLE_POLL_MS = 500;

/** The page's own part, kept across a hot swap. */
const pagePart = guardedPart({
  schema: z.object({
    // The stale-session page was seen and reported; nothing will start until a reload
    isUnavailableReported: z.boolean()
  }),
  create: () => ({ isUnavailableReported: false })
});

/** Installs every part on the page, adopting those an earlier version left. */
function startGlicBridge({ installation, part }: BridgeStart) {
  const app = connectToApp<GlicProtocolMap>({
    installation,
    timeoutMs: REQUEST_TIMEOUT_MS
  });
  const reports = appReports(app);
  const page = part(GlicPart.PAGE, pagePart);

  // ===========================================================================
  // Patches that must be in place before Glic's scripts run. The parts that ask whether Live is
  // running read it from `live`, created below; none of them asks before Glic's scripts run.
  // ===========================================================================

  keepPageVisible(installation);
  const tones = muteTones({
    installation,
    part
  });
  const voice = gateVoice({
    installation,
    part
  });
  const playback = watchPlayback({ installation });
  const callTool = appToolCalls({
    app,
    installation
  });

  const fullDuplex = enableFullDuplex({
    installation,
    report: () => undefined
  });

  const mic = installDesktopMic({
    installation,
    reopen: () => live.reopenMic(),
    part
  });

  reportLevels({
    installation,
    readers: {
      speaker: () => voice.rms(),
      microphone: () => mic.rms()
    },
    report: level => reports.level(level)
  });

  const glic = createGlicHost({
    session: {
      isActive: () => live.isActive(),
      capture: () =>
        app
          .sendMessage(GlicMessage.CAPTURE)
          .then(reply => pictureReplySchema.parse(reply))
          .catch(() => null),
      onClosePanel: () => reports.state(State.IDLE),
      onLateFrame: text => reports.diagnostic(text),
      onPageText: text => reports.diagnostic(text),
      // The app runs the tool against the user's Home and the model reads the result back, so
      // Gemini itself says what happened. A truthy result is sent back as the function response
      callTool(call) {
        reports.diagnostic(`tool call: ${call.name} ${call.args}`);
        return callTool(call);
      }
    },
    part
  });

  const boot = installBootstrap({
    installation,
    host: glic.host,
    events: {
      onBooted() {
        reports.booted();
        fullDuplex.replay();
      },
      onFailed: () => reports.startFailure(ErrorMessage.PAGE_DID_NOT_START)
    },
    part
  });
  // A stale Google session still loads /glic and even adopts our host, but then shows "Gemini isn't
  // available right now" (its cookie rotation 401s). Report it so the host can offer a fresh sign-in.
  if (!page.isUnavailableReported) {
    const watching = installation.repeat({
      milliseconds: UNAVAILABLE_POLL_MS,
      callback() {
        if (!pageSays(Phrase.UNAVAILABLE)) {
          return;
        }

        watching.stop();
        page.isUnavailableReported = true;
        reports.error(ErrorMessage.UNAVAILABLE);
      }
    });
  }

  const transcript = transcriptRelay({
    send: line => reports.transcript(line),
    part
  });
  // The first words of each user turn send the screen at once: Glic files a frame with whatever is
  // under way when it lands, and the regular nudge could leave the newest picture just outside the
  // question, so Gemini answered from the one before
  let lastUserLine = -1;
  function relayLine({ index, utterance }: { index: number; utterance: Utterance }) {
    const isNewUserLine = utterance.direction === Direction.USER && index !== lastUserLine;
    if (isNewUserLine) {
      lastUserLine = index;
      glic.refreshScreenNow(Date.now());
    }

    transcript.relay(index, utterance);
  }

  const wire = tapLiveTranscript({
    installation,
    relay(index, utterance) {
      if (live.isActive()) {
        relayLine({
          index,
          utterance
        });
      }
    },
    part
  });

  /** The caption scrape, only while the wire has carried no transcript. */
  function pumpCaptions() {
    if (wire.seen()) {
      return;
    }

    for (const [index, utterance] of readCaptions().entries()) {
      relayLine({
        index,
        utterance
      });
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
    isUnavailableReported: () => page.isUnavailableReported,
    installation,
    part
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
  app.onMessage(GlicMessage.HUSH_VOICE, ({ data }) => voice.setHushed(hushedSchema.parse(data)));
  // Gemini's picker speaks the voice in use the moment it opens: hushed, so the voice is first heard
  // from the card's own preview, once its list is up
  app.onMessage(GlicMessage.LIST_VOICES, async () => {
    voice.setHushed(true);
    try {
      const choices = await listVoices(text => reports.diagnostic(text));
      if (!choices.current) {
        voice.setHushed(false);
      }

      return choices;
    } catch (error) {
      voice.setHushed(false);
      throw error;
    }
  });
  app.onMessage(GlicMessage.PREVIEW_VOICE, ({ data }) =>
    previewVoice({
      voice: voiceNameSchema.parse(data),
      nextPlayedOut: playback.nextPlayedOut,
      onLastStep: () => voice.setHushed(false)
    })
  );
  app.onMessage(GlicMessage.USE_VOICE, async ({ data }) => {
    voice.setHushed(false);
    await useVoice(voiceNameSchema.parse(data));
    // The picker leaves Live's microphone stream dead while its buttons still look running: start it over
    live.reopenMic();
  });
  app.onMessage(GlicMessage.CLOSE_VOICES, async () => {
    voice.setHushed(false);
    await closeVoices();
    live.reopenMic();
  });
}

installBridge({
  name: PageScriptName.GLIC,
  start: startGlicBridge
});
