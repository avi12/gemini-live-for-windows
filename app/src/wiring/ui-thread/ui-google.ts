import type { MessagePort } from "node:worker_threads";

import { appDataDir } from "@gemini-live/protocol/app-data";
import { createMessagePortTransport } from "winui-svelte/state/host";

import type { Logger } from "@/google/ports.ts";
import { openSignInLink, serveSignIn } from "@/google/remote/sign-in-link.ts";
import type { SignInLink } from "@/google/remote/sign-in-link.ts";
import { createBrowserProfile } from "@/google/session/sign-in/browser-profile.ts";
import { createGoogleSignIn } from "@/google/session/sign-in/google-sign-in.ts";
import { onDevSwap } from "@/wiring/dev/dev-hot-swap.ts";
import { newestOf } from "@/wiring/dev/newest-of.ts";
import { createSignInWindow } from "@/wiring/ui-thread/sign-in/sign-in-window.ts";

interface SignInSetup {
  link: SignInLink;
  isDebugging: boolean;
  log: Logger;
}

// The sign-in window and everything it is made of, in front of the link
function serveWindow({ link, isDebugging, log }: SignInSetup) {
  const profile = createBrowserProfile({
    dataDir: appDataDir(),
    log
  });
  const signIn = createGoogleSignIn({
    profileDir: profile.directory,
    isDebugging,
    onSignedIn: (cookies, account) =>
      server.signedIn({
        cookies,
        account
      }),
    onClosed: () => server.closed(),
    log
  });
  const window = createSignInWindow({
    signIn,
    profile
  });
  const server = serveSignIn({
    link,
    window,
    log
  });
  return window;
}

// Makes the window again by the newest code. One in use stays as it is until the save after it is done:
// nothing else knows how to close it. A top-level function, so a swap replaces it too.
function serveNewestWindow({ live, setup }: { live: { window: ReturnType<typeof serveWindow> }; setup: SignInSetup }) {
  live.window = newestOf({
    current: live.window,
    isInUse: window => window.isInUse,
    make: () => serveWindow(setup),
    note: reason => setup.log.write(`dev: the sign-in window could not be made again, until the next save: ${reason}`)
  });
}

// The one part of the Google account that needs this thread: the window the person signs in with.
// Nothing opens until they ask for it, and its browser ends with it.
export function startGoogleSignIn({
  port,
  isDebugging,
  log
}: {
  port: MessagePort;
  isDebugging: boolean;
  log: (message: string) => void;
}) {
  const logger = { write: log };
  const setup: SignInSetup = {
    link: openSignInLink({
      transport: createMessagePortTransport({ port }),
      log: logger
    }),
    isDebugging,
    log: logger
  };
  const live = { window: serveWindow(setup) };
  onDevSwap(() =>
    serveNewestWindow({
      live,
      setup
    })
  );
}
