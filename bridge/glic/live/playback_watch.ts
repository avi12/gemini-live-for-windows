// Tells when the page's sounds have played out. Web Audio: every scheduled source (a buffer of speech,
// a tone) is counted from its start to its "ended". Audio elements (the picker's voice samples): the
// last one set playing is followed to its "ended", since the page's blips before it never end.
import type { Installation } from "@/shared/installation";

/** Waits on the page's playback: told when a source starts, when none is left playing, and when let go. */
interface PlaybackWaiter {
  onStart(): void;
  onMedia(element: HTMLMediaElement): void;
  onQuiet(): void;
  onRelease(): void;
}

/** AudioScheduledSourceNode's start as a plain function property, so it can be kept and called. */
interface PatchableSource {
  start: (this: AudioScheduledSourceNode, when?: number, offset?: number, duration?: number) => void;
}

/** HTMLMediaElement's play as a plain function property, so it can be kept and called. */
interface PatchableMedia {
  play: (this: HTMLMediaElement) => Promise<void>;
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

  const mediaPrototype: PatchableMedia = HTMLMediaElement.prototype;
  const { play } = mediaPrototype;

  installation.replace({
    target: mediaPrototype,
    key: "play",
    value(this: HTMLMediaElement) {
      for (const waiter of waiters) {
        waiter.onMedia(this);
      }

      return play.call(this);
    }
  });

  /**
   * Settles once a sound that starts from now on, and everything playing with it, has finished.
   * Take it before setting the sound off, so a start that comes at once is not missed.
   */
  function nextPlayedOut() {
    return new Promise<void>(resolve => {
      let hasStarted = false;
      let latest: HTMLMediaElement | undefined;
      const waiter: PlaybackWaiter = {
        onStart() {
          hasStarted = true;
        },
        onMedia(element) {
          latest = element;
          element.addEventListener(
            "ended",
            () => {
              const isLatest = latest === element;
              if (isLatest) {
                waiters.delete(waiter);
                resolve();
              }
            },
            { once: true }
          );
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
