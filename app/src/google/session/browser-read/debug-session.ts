import { type ChildProcess, spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import { createServer } from "node:net";

import { connectCdp } from "./cdp-client.ts";
import type { CdpClient } from "./cdp-client.ts";

const READY_TIMEOUT_MS = 15_000;
const READY_POLL_MS = 150;

// A free TCP port, picked by the OS; a different process could in principle grab it before the
// browser does, but that race is the same one every tool asking for an ephemeral port accepts
function freePort() {
  return new Promise<number>((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address !== null ? address.port : undefined;
      server.close(() => {
        if (port === undefined) {
          reject(new Error("no port was assigned"));
          return;
        }

        resolve(port);
      });
    });
  });
}

interface VersionResponse {
  webSocketDebuggerUrl?: string;
}

function isVersionResponse(value: unknown): value is VersionResponse {
  return typeof value === "object" && value !== null;
}

async function readWebSocketUrl(port: number) {
  const response = await fetch(`http://127.0.0.1:${port}/json/version`);
  if (!response.ok) {
    throw new Error(`the browser's debug endpoint answered ${response.status}`);
  }

  const parsed: unknown = await response.json();
  if (!isVersionResponse(parsed)) {
    throw new Error("the browser's debug endpoint answered in an unexpected shape");
  }

  const { webSocketDebuggerUrl } = parsed;
  if (webSocketDebuggerUrl === undefined) {
    throw new Error("the browser's debug endpoint has no websocket URL yet");
  }

  return webSocketDebuggerUrl;
}

// Polls until the debug endpoint answers, or the child exits first (a bad profile copy, a crash)
async function waitForWebSocketUrl({ child, port }: { child: ChildProcess; port: number }) {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  let exitError: Error | undefined;
  child.once("exit", code => {
    exitError = new Error(`the browser exited (code ${code}) before its debug port answered`);
  });

  while (Date.now() < deadline) {
    if (exitError) {
      throw exitError;
    }

    try {
      return await readWebSocketUrl(port);
    } catch {
      await new Promise(resolve => setTimeout(resolve, READY_POLL_MS));
    }
  }

  throw new Error("the browser's debug port never answered");
}

export interface DebugSession {
  cdp: CdpClient;
  close(): Promise<void>;
}

// Launches one browser executable headlessly on a throwaway profile copy, with its own debug
// port, and hands back a CDP client once it answers. `close()` ends the process and the profile
// copy; it never touches the user's own running browser.
export async function openDebugSession({
  executable,
  userDataDir,
  profileDirectory,
  cleanupDir
}: {
  executable: string;
  userDataDir: string;
  profileDirectory: string;
  // The directory to remove on close, once the child has exited; undefined skips cleanup
  cleanupDir?: string;
}) {
  const port = await freePort();
  const child = spawn(
    executable,
    [
      `--remote-debugging-port=${port}`,
      `--user-data-dir=${userDataDir}`,
      `--profile-directory=${profileDirectory}`,
      ...(process.env["GEMINI_LIVE_COOKIE_DEBUG_VISIBLE"] ? [] : ["--headless=new"]),
      "--no-first-run",
      "--no-default-browser-check",
      "--disable-extensions",
      "--disable-sync",
      "about:blank"
    ],
    {
      stdio: "ignore",
      windowsHide: true
    }
  );

  let webSocketUrl: string;
  try {
    webSocketUrl = await waitForWebSocketUrl({
      child,
      port
    });
  } catch (error) {
    child.kill();
    throw error;
  }

  const cdp = await connectCdp(webSocketUrl);

  return {
    cdp,
    async close() {
      cdp.close();
      const exited = new Promise<void>(resolve => child.once("exit", () => resolve()));
      child.kill();
      await exited;

      if (cleanupDir !== undefined) {
        await rm(cleanupDir, {
          recursive: true,
          force: true
        });
      }
    }
  };
}
