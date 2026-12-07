import { defineMessaging, type Messenger } from "@gemini-live/messaging";
import { InstanceVerdict, type LinkInfo, LinkMessage, type LinkProtocolMap } from "@gemini-live/protocol/link";
import { z } from "@gemini-live/protocol/zod";

import { collectCookies } from "@/lib/google-cookies";
import { readInstance, retire } from "@/lib/instance";
import { readLinkInfo } from "@/lib/native-host";
import { ReconnectController } from "@/lib/reconnect";
import { rotateGoogleSession } from "@/lib/refresh";
import { reloadIfUpdated } from "@/lib/self-update";
import { socketTransport } from "@/lib/socket-transport";

// The loopback WebSocket the desktop app hosts. It accepts only this extension's pinned ID. Its
// port is free-picked per run, so the extension asks the app's native messaging host for it, with
// a token, on every attempt: that works wherever the browser installed the extension from.
const LINK_PATH = "/google-session";

// The app may not be running yet; retry quietly until it is.
const RECONNECT_MS = 5000;

// The app says Hello the moment the socket opens. Whatever is on a stale port without saying it,
// with the right token, is not the app and never gets the session.
const HELLO_TIMEOUT_MS = 5000;

// The app answers from its own process at once; a slower reply means the link is gone.
const MESSAGE_TIMEOUT_MS = 10000;

// A sign-in or rotation changes several cookies at once; push them as one.
const ROTATION_DEBOUNCE_MS = 1500;

const instanceVerdictSchema = z.enum(InstanceVerdict);

/**
 * One attempt at the link: asking the native host for it, then the socket and its messenger (from
 * the moment the socket opens). `trusted` once the app's Hello carried the host's token; nothing
 * is sent or answered before that.
 */
interface Link {
  socket?: WebSocket;
  messenger?: Messenger<LinkProtocolMap>;
  trusted: boolean;
  closed: boolean;
}

const connection = new ReconnectController(connect, isLinkActive, RECONNECT_MS);

let pendingPush: ReturnType<typeof setTimeout> | undefined;

/**
 * Connects to the app unless already connected. Safe to call from the alarm and the
 * close-handler retry alike: never stacks sockets.
 */
export function ensureLinkConnected() {
  connection.ensure();
}

/** Pushes the session once a burst of cookie changes has settled. */
export function pushSessionSoon() {
  clearTimeout(pendingPush);
  pendingPush = setTimeout(async () => {
    await pushSession();
  }, ROTATION_DEBOUNCE_MS);
}

function isLinkActive(link: Link) {
  return !link.closed;
}

/** The messenger of the trusted, open link to the app, if there is one. */
function trustedMessenger() {
  const link = connection.current;
  return link?.trusted && link.socket?.readyState === WebSocket.OPEN ? link.messenger : undefined;
}

/**
 * Tells the app which install this is and whether the user just added it; false once the app
 * answered that the user has since added the extension elsewhere, and this install is turned off.
 */
async function announceInstance(messenger: Messenger<LinkProtocolMap>) {
  let verdict: InstanceVerdict = InstanceVerdict.SERVE;
  try {
    verdict = instanceVerdictSchema.parse(await messenger.sendMessage(LinkMessage.INSTANCE, await readInstance()));
  } catch {
    // An app from before installs were told apart, or an unknown answer: keep serving.
  }

  if (verdict === InstanceVerdict.SERVE) {
    return true;
  }

  await retire();
  return false;
}

/** The user just added this install: claim the session for this browser over the open link. */
export async function announceClaim() {
  const messenger = trustedMessenger();
  if (messenger) {
    await announceInstance(messenger);
  }
}

async function pushSession() {
  const messenger = trustedMessenger();
  if (!messenger) {
    return;
  }

  const cookies = await collectCookies();
  // The link can drop during the async cookie read; never answer through a replacement.
  if (trustedMessenger() !== messenger) {
    return;
  }

  // The link may drop before the app's receipt arrives; the next connect pushes again.
  messenger.sendMessage(LinkMessage.COOKIES, cookies).catch(() => undefined);
}

/** Ends this attempt once, and lets the controller schedule the next. */
function closeLink(link: Link) {
  if (link.closed) {
    return;
  }

  link.closed = true;
  link.messenger?.removeAllListeners();
  link.socket?.close();
  connection.disconnected(link);
}

/** Refuses anything but a Hello before the app has proven itself, ending the link as before. */
function requireTrusted(link: Link) {
  const isCurrentTrustedLink = connection.current === link && link.trusted;
  if (isCurrentTrustedLink) {
    return;
  }

  closeLink(link);
  throw new Error("Not trusted: Hello first");
}

function connect() {
  const link: Link = {
    trusted: false,
    closed: false
  };
  void readLinkInfo().then(info => {
    if (link.closed) {
      return;
    }

    if (!info) {
      closeLink(link);
      return;
    }

    open({
      link,
      info
    });
  });
  return link;
}

function open({ link, info }: { link: Link; info: LinkInfo }) {
  const socket = new WebSocket(`ws://127.0.0.1:${info.port}${LINK_PATH}`);
  link.socket = socket;
  const helloTimer = setTimeout(() => closeLink(link), HELLO_TIMEOUT_MS);

  socket.addEventListener("open", () => {
    const messenger = defineMessaging<LinkProtocolMap>(socketTransport(socket), {
      timeoutMs: MESSAGE_TIMEOUT_MS
    });
    link.messenger = messenger;

    messenger.onMessage(LinkMessage.HELLO, async ({ data: token }) => {
      const isStaleLink = connection.current !== link || token !== info.token;
      if (isStaleLink) {
        closeLink(link);
        throw new Error("Wrong token");
      }

      clearTimeout(helloTimer);
      link.trusted = true;
      // Answered before Hello is, so a retired install never pushes the browser's session
      const isServing = await announceInstance(messenger);
      if (isServing) {
        await pushSession();
      }
    });
    // The user added the extension to another browser since: turn this one off.
    messenger.onMessage(LinkMessage.RETIRE, async () => {
      requireTrusted(link);
      await retire();
    });
    // The app wants the current session now (e.g. it has none yet).
    messenger.onMessage(LinkMessage.QUERY, () => {
      requireTrusted(link);
      return collectCookies();
    });
    // The app's copy stopped working (Gemini says signed out / unavailable). Send what we have,
    // and rotate it; the new cookies follow through the cookie-change push.
    messenger.onMessage(LinkMessage.REFRESH, async () => {
      requireTrusted(link);
      await pushSession();
      await rotateGoogleSession();
    });
    // The app pings every ~20 s; the reply is the keepalive that holds this service worker awake.
    messenger.onMessage(LinkMessage.PING, () => requireTrusted(link));
    // The app put a new build in this extension's folder (dev): reload into it now rather than at
    // the next alarm. The browser's pages stay as they are; only this worker restarts.
    messenger.onMessage(LinkMessage.CHECK_UPDATE, async () => {
      requireTrusted(link);
      await reloadIfUpdated();
    });
  });
  socket.addEventListener("close", () => {
    clearTimeout(helloTimer);
    closeLink(link);
  });
  socket.addEventListener("error", () => closeLink(link));
}
