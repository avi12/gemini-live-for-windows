import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { TEST_MONITOR } from "@/live/fakes.ts";
import type { EncodedFrame } from "@/media/screen/frame/jpeg-encoder.ts";

import type { ForegroundWindow } from "./foreground-window.ts";
import { createOcrScreenTextReader } from "./screen-text.ts";

const OWN_PROCESS_ID = 100;
const ARTICLE: ForegroundWindow = {
  hwnd: 5n,
  title: "Article",
  processId: 200,
  appName: "msedge",
  bounds: {
    x: 0,
    y: 0,
    width: 1600,
    height: 900
  }
};
const MAIL: ForegroundWindow = {
  ...ARTICLE,
  hwnd: 6n,
  title: "Inbox",
  appName: "mail"
};
const FRAME: EncodedFrame = {
  jpeg: Uint8Array.of(1),
  width: 1600,
  height: 900
};

describe("the window changed while its picture was taken", () => {
  it("does not give one window's words under another's title", async () => {
    let foreground = ARTICLE;
    const grab = Promise.withResolvers<EncodedFrame>();
    const reader = createOcrScreenTextReader({
      foregroundWindow: () => foreground,
      foregroundDisplayName: () => TEST_MONITOR.deviceName,
      ownProcessId: OWN_PROCESS_ID,
      grab: () => grab.promise,
      // What the picture shows: whatever window is in front when it is taken
      readLines: () =>
        Promise.resolve([
          {
            words: [
              {
                text: foreground.title,
                bounds: {
                  x: 0,
                  y: 0,
                  width: 50,
                  height: 20
                }
              }
            ]
          }
        ])
    });

    const read = reader.read(TEST_MONITOR);
    foreground = MAIL;
    grab.resolve(FRAME);
    const view = await read;

    const isMixedUp = view?.title === ARTICLE.title && view.blocks.some(({ text }) => text === MAIL.title);
    assert.equal(isMixedUp, false, "the title and the words are of one window");
    assert.equal(view?.title, MAIL.title, "the window now in front is read instead");
  });

  it("gives nothing rather than a mix when the window keeps moving", async () => {
    let moves = 0;
    let pictures = 0;
    const reader = createOcrScreenTextReader({
      foregroundWindow: () => ({
        ...ARTICLE,
        bounds: {
          ...ARTICLE.bounds,
          x: moves
        }
      }),
      foregroundDisplayName: () => TEST_MONITOR.deviceName,
      ownProcessId: OWN_PROCESS_ID,
      grab() {
        moves += 1;
        pictures += 1;
        return Promise.resolve(FRAME);
      },
      readLines: () => Promise.reject(new Error("Nothing is read of a picture that is not of the window"))
    });
    assert.equal(await reader.read(TEST_MONITOR), undefined);
    assert.equal(pictures, 2);
  });
});
