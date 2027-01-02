import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { withSetCookies } from "@/google/account/set-cookie.ts";

// Whose account the app's requests are made with, as one state. `step` says what every event makes of
// it, and is the only place that does; what was asked of Google for the account before is not for this one.

export const AccountKind = {
  // The sign-in saved on this PC is not read yet
  UNREAD: "unread",
  // Its cookies are at hand; none at all with nobody signed in
  READ: "read"
} as const;

export type AccountState =
  | {
      kind: typeof AccountKind.UNREAD;
      // Counts who had the account, nobody included, which tells one from the next
      holder: number;
    }
  | {
      kind: typeof AccountKind.READ;
      holder: number;
      cookies: readonly BrowserCookie[];
    };

export const AccountEventKind = {
  // The sign-in saved on this PC was read
  LOADED: "loaded",
  // Google renewed some of the cookies with its answer
  RENEWED: "renewed",
  // Someone signed in, or out, which leaves no cookies
  REPLACED: "replaced"
} as const;

export type AccountEvent =
  | {
      kind: typeof AccountEventKind.LOADED | typeof AccountEventKind.REPLACED;
      cookies: readonly BrowserCookie[];
    }
  | {
      kind: typeof AccountEventKind.RENEWED;
      // The answer's set-cookie lines, and the host that sent them
      lines: readonly string[];
      host: string;
      nowMs: number;
    };

export const UNREAD_ACCOUNT: AccountState = {
  kind: AccountKind.UNREAD,
  holder: 0
};

/** The cookies requests are made with by now. */
export function cookiesOf(state: AccountState) {
  return state.kind === AccountKind.READ ? state.cookies : [];
}

function readAs({ holder, cookies }: { holder: number; cookies: readonly BrowserCookie[] }) {
  const next: AccountState = {
    kind: AccountKind.READ,
    holder,
    cookies
  };
  return next;
}

export function step({ state, event }: { state: AccountState; event: AccountEvent }) {
  switch (event.kind) {
    // Too late once someone has signed in or out meanwhile
    case AccountEventKind.LOADED:
      return state.kind === AccountKind.UNREAD
        ? readAs({
            holder: state.holder,
            cookies: event.cookies
          })
        : state;
    case AccountEventKind.RENEWED:
      return state.kind === AccountKind.READ
        ? readAs({
            holder: state.holder,
            cookies: withSetCookies({
              cookies: state.cookies,
              lines: event.lines,
              host: event.host,
              nowMs: event.nowMs
            })
          })
        : state;
    case AccountEventKind.REPLACED:
      return readAs({
        holder: state.holder + 1,
        cookies: event.cookies
      });
  }
}
