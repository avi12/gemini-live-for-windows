import { LiveEventKind } from "@/contracts/live-engine.ts";
import type { EngineKind, LiveEngine, LiveEvent } from "@/contracts/live-engine.ts";
import type { Region } from "@/contracts/monitor.ts";
import type { createEmitter } from "@/lib/emitter.ts";
import { keepSound, SOUND_LOST_REASON } from "@/live/engine/sound/sound.ts";
import type { createFrameLoop } from "@/live/frames/frame-loop.ts";
import type { createFrameSender } from "@/live/frames/frame-sender.ts";
import type { AudioDuplex } from "@/live/ports.ts";

interface SessionEngineParts {
  readonly kind: EngineKind;
  readonly audio: AudioDuplex;
  readonly events: ReturnType<typeof createEmitter<LiveEvent>>;
  readonly session: {
    open: () => Promise<void>;
    dispose: () => Promise<void>;
  };
  readonly frames: ReturnType<typeof createFrameSender>;
  readonly frameLoop: ReturnType<typeof createFrameLoop>;
  readonly unsubscribes: (() => void)[];
}

// What every engine that is one live session plus mic, speaker and screen loop shares: the same
// controls over the same parts, so the two engines differ only in how they build the session.
export function createSessionEngine({
  kind,
  audio,
  events,
  session,
  frames,
  frameLoop,
  unsubscribes
}: SessionEngineParts) {
  const sound = keepSound({
    audio,
    onLost: () =>
      events.emit({
        kind: LiveEventKind.ENDED,
        reason: SOUND_LOST_REASON
      })
  });

  return {
    kind,
    reportsLevels: true,
    isCameraShared: false,
    get monitor() {
      return frames.monitor;
    },
    get isMuted() {
      return audio.isMuted;
    },
    set isMuted(isMuted: boolean) {
      audio.isMuted = isMuted;
    },
    get region() {
      return frames.region;
    },
    set region(region: Region | undefined) {
      frames.region = region;
    },
    onEvent: events.subscribe,
    useCamera: () => Promise.resolve(false),
    async start() {
      await session.open();
      await audio.start();
      frameLoop.start();
    },
    share: next => frames.share(next),
    async dispose() {
      frameLoop.stop();
      for (const unsubscribe of unsubscribes) {
        unsubscribe();
      }
      // Before the audio closes, so that its end is not taken for a break
      sound.stop();
      audio.dispose();
      await session.dispose();
      events.clear();
    }
  } satisfies LiveEngine;
}
