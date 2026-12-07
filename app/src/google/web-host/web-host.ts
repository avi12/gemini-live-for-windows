import { defineMessaging, type ProtocolMap } from "@gemini-live/messaging";
import { ROTATE_COOKIES_URL } from "@gemini-live/protocol/google-session";
import { isError } from "@gemini-live/protocol/zod-guard";

import type { Logger } from "@/google/ports.ts";
import { errorMessage } from "@/lib/error-message.ts";

import { CrashVerdict, createCrashGuard } from "./guards/crash-guard.ts";
import { createSwitchableTransport } from "./transports.ts";
import type { PermissionDecision, PermissionKind, WebViewCore, WebViewFactory } from "./web-view-port.ts";
import { ProcessFailureKind } from "./web-view-port.ts";

const MAX_CRASH_STREAK = 3;
const CRASH_WINDOW_MS = 30_000;
const ROTATE_COOKIES_FILTER = `${ROTATE_COOKIES_URL}*`;

export const RecoveryFailure = {
  CRASH_LOOP: "crashLoop",
  REBUILD_FAILED: "rebuildFailed"
} as const;
export type RecoveryFailure = (typeof RecoveryFailure)[keyof typeof RecoveryFailure];

interface OnRecoveryFailedFailure {
  reason: RecoveryFailure;
  cause: Error | undefined;
}

export interface WebHostOptions {
  // For the log lines
  readonly name: string;
  readonly factory: WebViewFactory;
  readonly bridgeScript: string;
  // A message sent while the page navigates is lost, so every send times out
  readonly messageTimeoutMs: number;
  readonly isDebugging: boolean;
  readonly isNavigationAllowed: (uri: string) => boolean;
  readonly decidePermission: ((kind: PermissionKind) => PermissionDecision) | undefined;
  readonly log: Logger;
  readonly now: () => number;
  // Whether to block Google's RotateCookies endpoint; defaults to always blocking (for extension-owned sessions)
  readonly shouldBlockRotation?: () => boolean;
  // Wires up a freshly built engine: page-specific handlers, session, first navigation. Runs at
  // warm-up and after every rebuild.
  readonly onCoreReady: (core: WebViewCore) => void;
  // A crash is being recovered from; the page is about to reload
  readonly onRecovering: () => void;
  // Recovery gave up; the next ensureCore() tries again
  readonly onRecoveryFailed: (failure: OnRecoveryFailedFailure) => void;
}

// The live engine, or undefined before warm-up and while a crashed browser is being replaced.
// Always reach the page through this, never an old control: a dead control throws on every access.
interface CoreHolder {
  core: WebViewCore | undefined;
  building: Promise<void> | undefined;
  // The bridge every new control gets: the one built in, until a dev rebuild swaps in another
  bridgeScript: string;
}

type SwitchableChannel = ReturnType<typeof createSwitchableTransport>;

// Points the channel at a fresh control and hands it the host's policies, the cookie-rotation
// block and the bridge
async function buildCore({
  options,
  channel,
  holder,
  onProcessFailed
}: {
  options: WebHostOptions;
  channel: SwitchableChannel;
  holder: CoreHolder;
  onProcessFailed: (kind: ProcessFailureKind) => void;
}) {
  holder.core = undefined;
  channel.detach();
  const next = await options.factory.create({ isDebugging: options.isDebugging });
  next.onMessage(channel.receive);
  channel.attach(json => next.postMessage(json));
  next.onProcessFailed(onProcessFailed);
  next.onNavigation(options.isNavigationAllowed);

  if (options.decidePermission) {
    next.onPermission(options.decidePermission);
  }

  // While the companion extension owns the session, block RotateCookies so two writers can't
  // invalidate each other; when signed in directly in WebView2, allow rotation so it stays fresh
  next.blockRequests({
    filter: ROTATE_COOKIES_FILTER,
    ...(options.shouldBlockRotation && {
      shouldBlock: options.shouldBlockRotation
    })
  });
  await next.injectScript(holder.bridgeScript);
  holder.core = next;
  options.onCoreReady(next);
}

// A render crash reloads the page in place; a browser crash kills the whole control, so it is
// replaced. Repeated crashes in a short window stop looping.
async function recoverFromFailure({
  kind,
  options,
  channel,
  holder,
  crashGuard,
  ensureCore
}: {
  kind: ProcessFailureKind;
  options: WebHostOptions;
  channel: SwitchableChannel;
  holder: CoreHolder;
  crashGuard: ReturnType<typeof createCrashGuard>;
  ensureCore: () => Promise<WebViewCore | undefined>;
}) {
  options.log.write(`${options.name}: process failed (${kind})`);
  const isBrowserDead = kind === ProcessFailureKind.BROWSER_EXITED;
  const failed = holder.core;
  if (isBrowserDead) {
    holder.core = undefined;
    channel.detach();
  }

  const isCrashLoop = crashGuard.record() === CrashVerdict.GIVE_UP;
  if (isCrashLoop) {
    options.log.write(`${options.name}: crashing repeatedly; waiting for the next use to retry`);
    options.onRecoveryFailed({
      reason: RecoveryFailure.CRASH_LOOP,
      cause: undefined
    });
    return;
  }

  options.onRecovering();
  try {
    if (isBrowserDead) {
      await ensureCore();
      return;
    }

    failed?.reload();
  } catch (error) {
    const cause = isError(error) ? error : new Error(errorMessage(error));
    options.log.write(`${options.name}: recovery failed: ${cause.message}`);
    options.onRecoveryFailed({
      reason: RecoveryFailure.REBUILD_FAILED,
      cause
    });
  }
}

// A hidden WebView2 that rides the browser's Google session, the base of Gemini's glic page and of
// the Home page. It owns what is identical between them: the Chromium window and flags (in the
// factory), the cookie-rotation block, the injected bridge, the typed messenger to the page, and
// surviving a crashed browser process.
//
// A browser-process crash leaves the control permanently invalid, so recovery replaces the control
// itself, never just its core. The messenger and its handlers outlive every control.
export function createWebHost<TProtocolMap extends ProtocolMap>(options: WebHostOptions) {
  const channel = createSwitchableTransport();
  const messenger = defineMessaging<TProtocolMap>(channel.transport, { timeoutMs: options.messageTimeoutMs });
  const crashGuard = createCrashGuard({
    maxStreak: MAX_CRASH_STREAK,
    windowMs: CRASH_WINDOW_MS,
    now: options.now
  });
  const holder: CoreHolder = {
    core: undefined,
    building: undefined,
    bridgeScript: options.bridgeScript
  };

  // Brings the engine up if it isn't: at warm-up, or when a use finds it down after a crash that
  // recovery gave up on. Joins a build already in flight rather than starting a second.
  async function ensureCore() {
    if (holder.core) {
      return holder.core;
    }

    holder.building ??= buildCore({
      options,
      channel,
      holder,
      onProcessFailed(kind) {
        void recoverFromFailure({
          kind,
          options,
          channel,
          holder,
          crashGuard,
          ensureCore
        });
      }
    }).finally(() => {
      holder.building = undefined;
    });
    await holder.building;
    return holder.core;
  }

  // Dev: a rebuilt bridge goes into the page loaded now, which undoes the old one and carries on
  // from its state, so nothing reloads; later documents and rebuilt controls get it at their start
  async function swapBridge(code: string) {
    holder.bridgeScript = code;
    const { core } = holder;
    if (!core) {
      return;
    }

    await core.injectScript(code);
    await core.runScript(code);
    options.log.write(`${options.name}: bridge swapped in`);
  }

  return {
    messenger,
    ensureCore,
    swapBridge,
    get core() {
      return holder.core;
    }
  };
}
