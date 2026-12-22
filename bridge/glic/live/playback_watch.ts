// Tells when the page's sounds have played out, from Web Audio itself: every scheduled source (a
// buffer of speech, a tone) is counted from its start to its "ended", so a voice sample is over the
// moment the last source it started has finished, however long it runs and however it pauses.
import type { Installation } from "@/shared/installation";

/** Waits on the page's playback: told when a source starts, when none is left playing, and when let go. */
interface PlaybackWaiter {
  onStart(): void;
  onQuiet(): void;
  onRelease(): void;
}

/** AudioScheduledSourceNode's start as a plain function property, so it can be kept and called. */
interface PatchableSource {
  start: (this: AudioScheduledSourceNode, when?: number, offset?: number, duration?: number) => void;
}

/** Counts the page's playing sources, so a caller can wait for what is about to play to play out. */
export function watchPlayback({ installation }: { installation: Installation }) {
  const playing = new Set<AudioScheduledSourceNode>();
  const waiters = new Set<PlaybackWaiter>();
  const sourcePrototype: PatchableSource = AudioScheduledSourceNode.prototype;
  const { start } = sourcePrototype;

  function ended(source: AudioScheduledSourceNode) {
    playing.delete(source);

    if (playing.size > 0) {
      return;
    }

    for (const waiter of waiters) {
      waiter.onQuiet();
    }
  }

  installation.replace({
    target: sourcePrototype,
    key: "start",
    value(this: AudioScheduledSourceNode, ...timing: Parameters<PatchableSource["start"]>) {
      start.apply(this, timing);
      playing.add(this);
      this.addEventListener("ended", () => ended(this), { once: true });
      for (const waiter of waiters) {
        waiter.onStart();
      }
    }
  });

  /**
   * Settles once a sound that starts from now on, and everything playing with it, has finished.
   * Take it before setting the sound off, so a start that comes at once is not missed.
   */
  function nextPlayedOut() {
    return new Promise<void>(resolve => {
      let hasStarted = false;
      const waiter: PlaybackWaiter = {
        onStart() {
          hasStarted = true;
        },
        onQuiet() {
          if (!hasStarted) {
            return;
          }

          waiters.delete(waiter);
          resolve();
        },
        onRelease: resolve
      };
      waiters.add(waiter);
    });
  }

  // A swap lets go of every wait, so none hangs on the playback the old code watched
  installation.onDispose(() => {
    for (const waiter of waiters) {
      waiter.onRelease();
    }

    waiters.clear();
  });

  return { nextPlayedOut };
}
