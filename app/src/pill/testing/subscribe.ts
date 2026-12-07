// A fake port's subscription: keeps the listener for a test to call, and returns what removes it
export function subscribe<Listener>({ listeners, listener }: { listeners: Set<Listener>; listener: Listener }) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
