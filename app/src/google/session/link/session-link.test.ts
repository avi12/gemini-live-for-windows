import assert from "node:assert/strict";
import { once } from "node:events";
import { afterEach, describe, test } from "node:test";

import { defineMessaging } from "@gemini-live/messaging";
import {
  type BrowserCookie,
  EXTENSION_ORIGIN,
  InstanceVerdict,
  type LinkInfo,
  LinkMessage,
  type LinkProtocolMap
} from "@gemini-live/protocol/link";
import { WebSocket } from "ws";

import { createFrameTransport } from "@/google/web-host/transports.ts";

import { createSessionLink } from "./session-link.ts";

function cookie(name: string) {
  const result: BrowserCookie = {
    name,
    value: "v",
    domain: ".google.com",
    path: "/",
    secure: true,
    httpOnly: false,
    sameSite: null,
    expirationDate: null
  };
  return result;
}

const TOKEN_HEX_LENGTH = 64;
const SETTLE_MS = 100;
const stoppers: (() => void)[] = [];

afterEach(() => {
  for (const stop of stoppers.splice(0)) {
    stop();
  }
});

async function startLink() {
  const published: LinkInfo[] = [];
  const link = createSessionLink({
    log: {
      write: () => undefined
    },
    publisher: {
      async publish(info) {
        published.push(info);
      }
    },
    pingIntervalMs: 60_000,
    messageTimeoutMs: 2000
  });
  stoppers.push(link.stop);
  const port = await link.start();
  assert.ok(port);
  const [info] = published;
  assert.ok(info);
  assert.equal(info.port, port);
  return {
    link,
    port,
    token: info.token
  };
}

// The extension's side: answers Hello, Query, Refresh and Ping like extension/src/lib/link.ts
function connectExtension({ port, cookies }: { port: number; cookies: BrowserCookie[] }) {
  const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: EXTENSION_ORIGIN });
  stoppers.push(() => socket.terminate());
  const tokens: string[] = [];
  const seen = {
    tokens,
    refreshes: 0,
    pings: 0,
    updateChecks: 0,
    retires: 0
  };
  const messenger = defineMessaging<LinkProtocolMap>(
    createFrameTransport({
      send: json => socket.send(json),
      onFrame: listener =>
        socket.on("message", data => {
          if (Buffer.isBuffer(data)) {
            listener(data.toString("utf8"));
          }
        })
    }),
    { timeoutMs: 2000 }
  );
  messenger.onMessage(LinkMessage.HELLO, message => {
    seen.tokens.push(message.data);
  });
  messenger.onMessage(LinkMessage.QUERY, () => cookies);
  messenger.onMessage(LinkMessage.REFRESH, () => {
    seen.refreshes += 1;
  });
  messenger.onMessage(LinkMessage.PING, () => {
    seen.pings += 1;
  });
  messenger.onMessage(LinkMessage.CHECK_UPDATE, () => {
    seen.updateChecks += 1;
  });
  messenger.onMessage(LinkMessage.RETIRE, () => {
    seen.retires += 1;
  });
  return {
    socket,
    messenger,
    seen
  };
}

describe("session link", () => {
  test("greets the extension with this run's token and then counts it connected", async () => {
    const { link, port, token } = await startLink();
    const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
    const extension = connectExtension({
      port,
      cookies: []
    });
    await connected;
    assert.deepEqual(extension.seen.tokens, [token]);
    assert.equal(link.source.isExtensionConnected, true);
    assert.equal(token.length, TOKEN_HEX_LENGTH);
  });

  test("refuses any other origin", async () => {
    const { port } = await startLink();
    const socket = new WebSocket(`ws://127.0.0.1:${port}`, { origin: "https://evil.example" });
    stoppers.push(() => socket.terminate());
    const [error] = await once(socket, "error");
    assert.match(String(error), /403/);
  });

  test("delivers only the auth cookies of a push", async () => {
    const { link, port } = await startLink();
    const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
    const extension = connectExtension({
      port,
      cookies: []
    });
    await connected;
    const delivered = new Promise<readonly BrowserCookie[]>(resolve => link.source.onCookies(resolve));
    await extension.messenger.sendMessage(LinkMessage.COOKIES, [cookie("SID"), cookie("_ga")]);
    assert.deepEqual(
      (await delivered).map(item => item.name),
      ["SID"]
    );
  });

  test("asks for the cookies on request and for a refresh", async () => {
    const { link, port } = await startLink();
    const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
    const extension = connectExtension({
      port,
      cookies: [cookie("__Secure-1PSID"), cookie("tracking")]
    });
    await connected;
    const delivered = new Promise<readonly BrowserCookie[]>(resolve => link.source.onCookies(resolve));
    link.source.requestCookies();
    assert.deepEqual(
      (await delivered).map(item => item.name),
      ["__Secure-1PSID"]
    );

    link.source.requestRefresh();
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.equal(extension.seen.refreshes, 1);
  });

  test("a claim retires the other browsers, and one connecting later without a claim", async () => {
    const { link, port } = await startLink();
    const connections = { count: 0 };
    const bothConnected = new Promise<void>(resolve =>
      link.source.onConnected(() => {
        connections.count += 1;

        if (connections.count === 2) {
          resolve();
        }
      })
    );
    const chrome = connectExtension({
      port,
      cookies: []
    });
    const edge = connectExtension({
      port,
      cookies: []
    });
    await bothConnected;

    const verdict = await edge.messenger.sendMessage(LinkMessage.INSTANCE, {
      id: "edge",
      claimedAt: Date.now()
    });
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.equal(verdict, InstanceVerdict.SERVE);
    assert.equal(chrome.seen.retires, 1);
    assert.equal(edge.seen.retires, 0);

    const late = await chrome.messenger.sendMessage(LinkMessage.INSTANCE, {
      id: "chrome",
      claimedAt: null
    });
    assert.equal(late, InstanceVerdict.RETIRE);
  });

  test("reports the link up when an extension connects, and down only when none that serves is left", async () => {
    const { link, port } = await startLink();
    const changes: boolean[] = [];
    link.onExtensionLinkChanged(isLinked => changes.push(isLinked));
    const chrome = connectExtension({
      port,
      cookies: []
    });
    const edge = connectExtension({
      port,
      cookies: []
    });
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    await edge.messenger.sendMessage(LinkMessage.INSTANCE, {
      id: "edge",
      claimedAt: Date.now()
    });
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.deepEqual(changes, [true, true]);

    // The outclaimed one turning itself off leaves the link as it was
    chrome.socket.close();
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.equal(link.isExtensionLinked, true);
    assert.deepEqual(changes, [true, true]);

    edge.socket.close();
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.deepEqual(changes, [true, true, false]);
  });

  test("tells the connected extension to check for a new build", async () => {
    const { link, port } = await startLink();
    const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
    const extension = connectExtension({
      port,
      cookies: []
    });
    await connected;
    link.requestExtensionUpdate();
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.equal(extension.seen.updateChecks, 1);
  });

  test("takes no cookies while two browsers have the extension, then those of the one left", async () => {
    const { link, port } = await startLink();
    const delivered: string[] = [];
    const several: boolean[] = [];
    link.source.onCookies(cookies => delivered.push(...cookies.map(item => item.name)));
    link.source.onSeveralBrowsers(isSeveral => several.push(isSeveral));
    async function connectBrowser(name: string) {
      const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
      const browser = connectExtension({
        port,
        cookies: [cookie(name)]
      });
      await connected;
      return browser;
    }

    const first = await connectBrowser("SID");
    const second = await connectBrowser("__Secure-1PSID");
    assert.equal(link.source.isInSeveralBrowsers, true);
    await second.messenger.sendMessage(LinkMessage.COOKIES, [cookie("__Secure-1PSID")]);
    assert.deepEqual(delivered, []);

    first.socket.close();
    await once(first.socket, "close");
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.deepEqual(delivered, ["__Secure-1PSID"]);
    assert.deepEqual(several, [true, false]);
  });

  test("is no longer connected once the extension leaves", async () => {
    const { link, port } = await startLink();
    const connected = new Promise<void>(resolve => link.source.onConnected(resolve));
    const extension = connectExtension({
      port,
      cookies: []
    });
    await connected;
    extension.socket.close();
    await once(extension.socket, "close");
    await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
    assert.equal(link.source.isExtensionConnected, false);
  });
});
