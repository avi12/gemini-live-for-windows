import { defineMessaging, type Messenger } from "@gemini-live/messaging";
import {
  type BrowserCookie,
  browserCookiesSchema,
  extensionInstanceSchema,
  InstanceVerdict,
  LinkMessage,
  type LinkProtocolMap
} from "@gemini-live/protocol/link";
import { WebSocket } from "ws";

import type { Logger } from "@/google/ports.ts";
import { authCookies, hasSession } from "@/google/session/cookies.ts";
import { createFrameTransport } from "@/google/web-host/transports.ts";
import { errorMessage } from "@/lib/error-message.ts";

import type { createExtensionClaims } from "./extension-claims.ts";

type Client = Messenger<LinkProtocolMap>;
// What the app tells every extension to do, with nothing to answer
type CommandMessage =
  | typeof LinkMessage.PING
  | typeof LinkMessage.REFRESH
  | typeof LinkMessage.CHECK_UPDATE
  | typeof LinkMessage.RETIRE;

// Answers an install's announcement (extension-claims.ts)
type JudgeInstance = (announcement: { client: Client; instance: unknown }) => Promise<InstanceVerdict>;

interface Received {
  client: Client;
  cookies: unknown;
}

function createSocketTransport(socket: WebSocket) {
  return createFrameTransport({
    send(json) {
      const isOpen = socket.readyState === WebSocket.OPEN;
      if (isOpen) {
        socket.send(json);
      }
    },
    onFrame: listener =>
      socket.on("message", (data, isBinary) => {
        const isText = !isBinary && Buffer.isBuffer(data);
        if (!isText) {
          return;
        }

        listener(data.toString("utf8"));
      })
  });
}

async function greet({
  socket,
  messenger,
  token,
  log
}: {
  socket: WebSocket;
  messenger: Client;
  token: string;
  log: Logger;
}) {
  try {
    await messenger.sendMessage(LinkMessage.HELLO, token);
    return true;
  } catch (error) {
    log.write(`session link: hello refused: ${errorMessage(error)}`);
    socket.terminate();
    return false;
  }
}

function deliverCookies({
  cookies,
  log,
  onCookies
}: {
  cookies: unknown;
  log: Logger;
  onCookies: (cookies: readonly BrowserCookie[]) => void;
}) {
  const parsed = browserCookiesSchema.safeParse(cookies);
  if (!parsed.success) {
    log.write("session link: cookies in an unknown shape");
    return;
  }

  const auth = authCookies(parsed.data);
  // A signed-out browser has nothing to offer, and must not replace a working session
  if (!hasSession(auth)) {
    log.write("session link: a signed-out browser, ignored");
    return;
  }

  log.write(`session link: ${auth.length} auth cookies from the browser`);
  onCookies(auth);
}

async function queryCookies({
  client,
  log,
  receive
}: {
  client: Client;
  log: Logger;
  receive: (received: Received) => void;
}) {
  try {
    receive({
      client,
      cookies: await client.sendMessage(LinkMessage.QUERY)
    });
  } catch (error) {
    log.write(`session link query: ${errorMessage(error)}`);
  }
}

// The socket's messenger once it has said hello with the token; undefined when it was refused
async function openClient({
  socket,
  token,
  log,
  messageTimeoutMs,
  receive,
  judgeInstance,
  onClosed
}: {
  socket: WebSocket;
  token: string;
  log: Logger;
  messageTimeoutMs: number;
  receive: (received: Received) => void;
  judgeInstance: JudgeInstance;
  onClosed: (client: Client) => void;
}) {
  const messenger = defineMessaging<LinkProtocolMap>(createSocketTransport(socket), { timeoutMs: messageTimeoutMs });
  messenger.onMessage(LinkMessage.COOKIES, message => {
    receive({
      client: messenger,
      cookies: message.data
    });
  });
  // Sent while the extension answers Hello, so it is judged before it pushes any cookies
  messenger.onMessage(LinkMessage.INSTANCE, message =>
    judgeInstance({
      client: messenger,
      instance: message.data
    })
  );
  socket.on("error", error => log.write(`session link: ${error.message}`));
  socket.on("close", () => onClosed(messenger));

  const isGreeted = await greet({
    socket,
    messenger,
    token,
    log
  });
  return isGreeted ? messenger : undefined;
}

// The extension connections that said hello with this run's token: what they send, and what the
// app asks of them
export function createLinkClients({
  log,
  token,
  messageTimeoutMs,
  onCookies,
  onConnected,
  onLinkChanged,
  onSeveralBrowsers,
  claims
}: {
  log: Logger;
  token: string;
  messageTimeoutMs: number;
  onCookies: (cookies: readonly BrowserCookie[]) => void;
  onConnected: () => void;
  // True each time a browser's extension connects (also a second one), false once none is left
  onLinkChanged: (isLinked: boolean) => void;
  onSeveralBrowsers: (isSeveral: boolean) => void;
  claims: ReturnType<typeof createExtensionClaims>;
}) {
  const clients = new Set<Client>();
  let isSeveral = false;
  // Installs told to turn themselves off (outclaimed by the browser the user added last): they are
  // about to disconnect and are not the link
  const retired = new WeakSet<Client>();

  // Only one browser serves at a time, so one outclaimed (or going while another serves) is no news. The
  // link is gone once no install that serves is left.
  function dropLinkIfNoneServes() {
    const isServing = [...clients].some(client => !retired.has(client));
    if (!isServing) {
      onLinkChanged(false);
    }
  }

  // The browser the user added the extension to last serves the session: when an install claims
  // it, every other one is retired, and one that never claimed it since is retired as it connects
  async function judgeInstance({ client, instance }: { client: Client; instance: unknown }) {
    const parsed = extensionInstanceSchema.safeParse(instance);
    if (!parsed.success) {
      log.write("session link: an install in an unknown shape, left serving");
      return InstanceVerdict.SERVE;
    }

    const judged = await claims.judge(parsed.data);
    if (judged.isTakingOver) {
      log.write("session link: the extension was added to a browser; retiring it everywhere else");
      for (const other of clients) {
        if (other !== client) {
          retired.add(other);
          send({
            client: other,
            type: LinkMessage.RETIRE
          });
        }
      }
    }

    if (judged.verdict === InstanceVerdict.RETIRE) {
      retired.add(client);
      log.write("session link: the extension in a browser it has since been added elsewhere, retired");
    }

    return judged.verdict;
  }

  // Each browser has its own session, maybe of another account, so cookies count only while one
  // browser has the extension on
  function receive({ client, cookies }: Received) {
    const hasOtherBrowser = [...clients].some(other => other !== client);
    if (hasOtherBrowser) {
      log.write("session link: the extension is on in several browsers, cookies ignored");
      return;
    }

    deliverCookies({
      cookies,
      log,
      onCookies
    });
  }

  function queryAll() {
    return Promise.all(
      [...clients].map(client =>
        queryCookies({
          client,
          log,
          receive
        })
      )
    );
  }

  // Tells when the extension goes on in a second browser, and when only one is left: then after
  // taking that one's session, which was ignored meanwhile
  async function recount() {
    const isNowSeveral = clients.size > 1;
    if (isNowSeveral === isSeveral) {
      return;
    }

    isSeveral = isNowSeveral;

    if (!isNowSeveral) {
      await queryAll();
    }

    const isStillSo = isNowSeveral === isSeveral;
    if (isStillSo) {
      onSeveralBrowsers(isNowSeveral);
    }
  }

  async function serve(socket: WebSocket) {
    const messenger = await openClient({
      socket,
      token,
      log,
      messageTimeoutMs,
      receive,
      judgeInstance,
      onClosed(closed) {
        if (clients.delete(closed)) {
          log.write("session link: extension disconnected");

          retired.delete(closed);
          dropLinkIfNoneServes();
          void recount();
        }
      }
    });
    if (!messenger) {
      return;
    }

    clients.add(messenger);
    log.write("session link: extension connected");
    onLinkChanged(true);
    onConnected();
    await recount();
  }

  function send({ client, type }: { client: Client; type: CommandMessage }) {
    client.sendMessage(type).catch(error => log.write(`session link ${type}: ${errorMessage(error)}`));
  }

  function sendAll(type: CommandMessage) {
    for (const client of clients) {
      send({
        client,
        type
      });
    }
  }

  return {
    serve,
    get count() {
      return clients.size;
    },
    // Keeps every connected extension awake
    ping: () => sendAll(LinkMessage.PING),
    requestRefresh: () => sendAll(LinkMessage.REFRESH),
    // A new build is in the extension's folder: each connected extension reloads into it
    requestUpdateCheck: () => sendAll(LinkMessage.CHECK_UPDATE),
    requestCookies() {
      void queryAll();
    },
    clear() {
      clients.clear();
    }
  };
}
