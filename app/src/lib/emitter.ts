// A set of listeners for one event type; subscribe() hands back the way to unsubscribe
export function createEmitter<TEvent>() {
  const listeners = new Set<(event: TEvent) => void>();

  function subscribe(listener: (event: TEvent) => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  function emit(event: TEvent) {
    for (const listener of listeners) {
      listener(event);
    }
  }

  return {
    subscribe,
    emit,
    clear() {
      listeners.clear();
    }
  };
}
