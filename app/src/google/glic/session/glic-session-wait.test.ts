import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { sessionNoticeFor } from "./glic-session-wait.ts";

describe("session notices", () => {
  test("say what the user can do about the missing session", () => {
    assert.equal(
      sessionNoticeFor({
        isConnected: true,
        isInstalled: true,
        isStale: true
      }),
      "Refreshing your Google session…"
    );
    assert.equal(
      sessionNoticeFor({
        isConnected: true,
        isInstalled: true,
        isStale: false
      }),
      "Sign in to Google in your browser"
    );
    assert.equal(
      sessionNoticeFor({
        isConnected: false,
        isInstalled: true,
        isStale: true
      }),
      "Waiting for your browser…"
    );
    assert.equal(
      sessionNoticeFor({
        isConnected: false,
        isInstalled: false,
        isStale: false
      }),
      "One-time setup"
    );
  });
});
