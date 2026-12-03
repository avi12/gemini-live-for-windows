// Everything one bridge installs into its page - listeners, timers, patched properties - recorded as
// it is installed, so a newer bridge can undo all of it before installing itself (a hot swap in dev).

/** One way to undo part of an installation. */
type Undo = () => void;

/** What a target that can be listened to needs; EventTarget and chrome.webview both fit. */
interface Listenable<TEvent> {
  addEventListener(type: string, listener: (event: TEvent) => void, options?: AddEventListenerOptions | boolean): void;
  removeEventListener(
    type: string,
    listener: (event: TEvent) => void,
    options?: AddEventListenerOptions | boolean
  ): void;
}

/**
 * Puts `key` on `target` back as it was: its own descriptor, or none, so it falls back to the
 * inherited one again (a prototype's method or getter).
 */
function restorer<TTarget extends object, TKey extends keyof TTarget>({ target, key }: { target: TTarget; key: TKey }) {
  const original = Object.getOwnPropertyDescriptor(target, key);
  return () => {
    if (original) {
      Object.defineProperty(target, key, original);
      return;
    }

    delete target[key];
  };
}

/** Records what a bridge installs; `dispose` undoes it all, newest first, once. */
export function createInstallation() {
  const undos: Undo[] = [];
  let isDisposed = false;

  function onDispose(undo: Undo) {
    undos.push(undo);
  }

  return {
    onDispose,
    get isDisposed() {
      return isDisposed;
    },
    /** Adds a listener that the dispose removes. */
    listen<TEvent>({
      target,
      type,
      listener,
      options
    }: {
      target: Listenable<TEvent>;
      type: string;
      listener: (event: TEvent) => void;
      options?: AddEventListenerOptions | boolean;
    }) {
      target.addEventListener(type, listener, options);
      onDispose(() => target.removeEventListener(type, listener, options));
    },
    /** setInterval that the dispose clears; `stop` on the returned timer ends it early. */
    repeat({ callback, milliseconds }: { callback: () => void; milliseconds: number }) {
      const timer = setInterval(callback, milliseconds);
      function stop() {
        clearInterval(timer);
      }

      onDispose(stop);
      return { stop };
    },
    /** Assigns a property (a prototype's method, say) that the dispose puts back as it was. */
    replace<TTarget extends object, TKey extends keyof TTarget>({
      target,
      key,
      value
    }: {
      target: TTarget;
      key: TKey;
      value: TTarget[TKey];
    }) {
      onDispose(
        restorer({
          target,
          key
        })
      );
      target[key] = value;
    },
    /** Defines a property (a getter, say) that the dispose puts back as it was. */
    define<TTarget extends object>({
      target,
      key,
      descriptor
    }: {
      target: TTarget;
      key: keyof TTarget;
      descriptor: PropertyDescriptor;
    }) {
      onDispose(
        restorer({
          target,
          key
        })
      );
      Object.defineProperty(target, key, descriptor);
    },
    /** Undoes everything, newest first; one undo that throws never stops the rest. */
    dispose() {
      if (isDisposed) {
        return;
      }

      isDisposed = true;
      for (const undo of undos.reverse()) {
        try {
          undo();
        } catch {
          // A property the page froze since stays as it is.
        }
      }
      undos.length = 0;
    }
  };
}

export type Installation = ReturnType<typeof createInstallation>;
