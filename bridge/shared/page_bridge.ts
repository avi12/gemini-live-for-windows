// Each page bridge runs in the top frame only, and owns its page alone: a bridge injected again (a
// hot swap in dev) first undoes the one before it, then carries on from the state it handed over.
import { createInstallation } from "./installation.ts";

/** Which page a bridge runs in. */
export const BridgeKind = {
  GLIC: "glic",
  HOME: "home"
} as const;
type BridgeKind = (typeof BridgeKind)[keyof typeof BridgeKind];

/** What a bridge leaves on its page so the next one can take over. */
interface PageBridge {
  readonly kind: BridgeKind;
  /** Undoes everything the bridge installed; the state the next bridge carries on with. */
  dispose(): unknown;
}

declare global {
  interface Window {
    geminiLiveBridge?: PageBridge;
    /** Set by bridges from before hot swapping, which cannot be undone. */
    glicBridgeInstalled?: boolean;
    /** Set by bridges from before hot swapping, which cannot be undone. */
    homeBridgeInstalled?: boolean;
  }
}

/** Undoes the bridge already on the page, if any; what it handed over. */
function disposePrevious() {
  const previous = window.geminiLiveBridge;
  window.geminiLiveBridge = undefined;
  try {
    return previous?.dispose();
  } catch {
    // A bridge that failed to hand over: start afresh.
    return undefined;
  }
}

/**
 * Claims the page for a bridge: undefined outside the top frame (or beside a bridge that cannot be
 * undone), else a fresh installation, what the previous bridge handed over, and `publish`, which
 * leaves this bridge on the page with the state it will hand over in turn.
 */
export function takeOverPage(kind: BridgeKind) {
  const hasLegacyBridge = Boolean(window.glicBridgeInstalled ?? window.homeBridgeInstalled);
  const isClaimable = window.top === window && (window.geminiLiveBridge !== undefined || !hasLegacyBridge);
  if (!isClaimable) {
    return undefined;
  }

  const handover = disposePrevious();
  const installation = createInstallation();
  return {
    installation,
    handover,
    publish(handOver: () => unknown) {
      window.geminiLiveBridge = {
        kind,
        dispose() {
          try {
            return handOver();
          } finally {
            installation.dispose();
          }
        }
      };
    }
  };
}
