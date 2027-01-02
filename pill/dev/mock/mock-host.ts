import { pillActionSchema, VIEW_NAME } from "@gemini-live/protocol/view";
import type { PillAction, PillView, WindowProtocol } from "@gemini-live/protocol/view";
import { defineMessaging } from "winui-svelte/messaging";
import { diff, MessageType } from "winui-svelte/state/host";
import type { StateProtocol, Transport } from "winui-svelte/state/host";

import { report } from "#dev/report.ts";

import { ScenarioName } from "./scenario-views.ts";
import { scenarioView } from "./scenarios.ts";

type MockProtocol = StateProtocol<PillAction> & WindowProtocol;

const LEVEL_TICK_MILLISECONDS = 80;
const LEVEL_PRECISION = 100;
const LEVEL_WAVE_STEP = 0.35;
// Speech on the Google app's 0..1 decibel scale, as followGlow sends it: 0.3 to 0.9
const LEVEL_SWING = 0.3;
const LEVEL_BASE = 0.6;
const SPEECH_PERIOD_TICKS = 40;
const SPEECH_PAUSE_TICKS = 12;
const SECTION_TICK_MILLISECONDS = 1500;
const SECTION_ROUND = [
  ScenarioName.CAPTIONS,
  ScenarioName.VOICES,
  ScenarioName.CONNECT_CARD,
  ScenarioName.CAPTIONS,
  ScenarioName.CONNECT_CARD,
  ScenarioName.VOICES
] as const;
const STREAM_TICK_MILLISECONDS = 200;
const STREAM_DELAY_TICKS = 10;
const STREAMED_ANSWER =
  "Based on what's on your screen, I can assist you with technical projects, like understanding or " +
  "troubleshooting software repositories. I can summarize documentation, help navigate complex topics, " +
  "or assist with general research and daily tasks.";

function levelAt(tick: number) {
  const isPause = tick % SPEECH_PERIOD_TICKS < SPEECH_PAUSE_TICKS;
  if (isPause) {
    return 0;
  }

  return LEVEL_BASE + LEVEL_SWING * Math.sin(tick * LEVEL_WAVE_STEP);
}

export function serveMockView({ transport, scenario }: { transport: Transport; scenario: ScenarioName }) {
  const messaging = defineMessaging<MockProtocol>({
    transport,
    onError: error => report(error.message)
  });
  let current: PillView | undefined;
  let isWindowUp = false;
  let levelTimer: ReturnType<typeof setInterval> | undefined;

  messaging.onMessage(MessageType.action, message => {
    const parsed = pillActionSchema.safeParse(message.data);
    if (!parsed.success) {
      throw new Error(parsed.error.message);
    }

    report(`action ${JSON.stringify(parsed.data)}`);
  });

  function publish(next: PillView) {
    if (!current) {
      messaging.notify(MessageType.snapshot, {
        name: VIEW_NAME,
        value: next
      });
    } else {
      const ops = diff({
        previous: current,
        next
      });
      messaging.notify(MessageType.patch, {
        name: VIEW_NAME,
        ops
      });
    }

    current = next;
  }

  function animateLevel(base: PillView) {
    let tick = 0;
    levelTimer = setInterval(() => {
      tick += 1;
      publish({
        ...base,
        glow: {
          ...base.glow,
          level: Math.round(levelAt(tick) * LEVEL_PRECISION) / LEVEL_PRECISION
        }
      });
    }, LEVEL_TICK_MILLISECONDS);
  }

  // A conversation arriving as it does live: the question, then the answer a few words at a time
  function animateStream(base: PillView) {
    const words = STREAMED_ANSWER.split(" ");
    let tick = 0;
    levelTimer = setInterval(() => {
      tick += 1;
      const shown = tick - STREAM_DELAY_TICKS;
      const isWaiting = shown < 0;
      if (isWaiting) {
        return;
      }

      const question = {
        id: "line-1",
        text: "What can you do?",
        isUser: true,
        isNote: false
      };
      const answer = {
        id: "line-2",
        text: words.slice(0, shown).join(" "),
        isUser: false,
        isNote: false
      };
      publish({
        ...base,
        lines: shown === 0 ? [question] : [question, answer]
      });
    }, STREAM_TICK_MILLISECONDS);
  }

  // From one section of the card to the next, in both directions between every two
  function animateSections() {
    let tick = 0;
    levelTimer = setInterval(() => {
      // Changes sent before the window is up would all land at once
      if (!isWindowUp) {
        return;
      }

      tick += 1;
      const next = SECTION_ROUND[tick % SECTION_ROUND.length];
      if (next) {
        publish(scenarioView(next));
      }
    }, SECTION_TICK_MILLISECONDS);
  }

  function show(name: ScenarioName) {
    clearInterval(levelTimer);
    const next = scenarioView(name);
    const isAnimated = name === ScenarioName.LISTENING;
    publish(next);

    if (isAnimated) {
      animateLevel(next);
    }

    if (name === ScenarioName.STREAMING) {
      animateStream(next);
    }

    if (name === ScenarioName.SECTIONS) {
      animateSections();
    }

    report(`scenario ${name}`);
  }

  show(scenario);

  return {
    show,
    windowIsUp() {
      isWindowUp = true;
      report("the window is up");
    },
    close() {
      clearInterval(levelTimer);
      messaging.close();
    }
  };
}
