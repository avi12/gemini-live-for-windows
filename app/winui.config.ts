import path from "node:path";

import { z } from "@gemini-live/protocol/zod";
import { defineConfig, ThreadFormat } from "winui-svelte/config";

import { copyBuildAssets } from "../scripts/copy-build-assets.ts";
import { aliasPlugin } from "./alias.ts";
import { WorkerEntry } from "./src/wiring/dev/worker-entries.ts";

const PROJECT_ROOT = import.meta.dirname;
const SRC = path.join(PROJECT_ROOT, "src");

// How the threads ship, set by scripts/install.ps1: a dev install ships them in the runner format too, so a
// `bun run dev` started while the app already runs takes its threads over in place; a release (and any
// build that does not say) ships the plain bundle
const THREAD_FORMAT_VARIABLE = "GEMINI_LIVE_THREAD_FORMAT";
const threadFormat = z
  .enum(Object.values(ThreadFormat))
  .catch(ThreadFormat.BUNDLE)
  .parse(process.env[THREAD_FORMAT_VARIABLE]);

// main.js (the background entrypoint) starts the app, window.js is the UI thread (it carries the pill, the overlays and the
// Google sign-in window), audio-worker.js is the audio thread each conversation starts, uia-worker.js is the thread that reads another window's text,
// screen-capture-worker.js is the thread that grabs and encodes the screen frames, and camera-worker.js
// is winui-svelte's camera thread (Windows opens a camera only off the UI thread's apartment)
export default defineConfig({
  manifest: {
    name: "GeminiLive",
    description: "Gemini Live for Windows"
  },
  build: {
    threadFormat,
    // V8 keeps a bundle's text in memory for as long as its thread runs
    isMinified: true,
    entries: {
      window: path.join(SRC, "window.ts"),
      [WorkerEntry.AUDIO]: path.join(SRC, "media", "audio", "audio-worker.ts"),
      [WorkerEntry.UIA]: path.join(SRC, "media", "screen-text", "uia-worker.ts"),
      [WorkerEntry.SCREEN_CAPTURE]: path.join(SRC, "media", "screen", "screen-capture-worker.ts"),
      [WorkerEntry.CAMERA]: path.join(SRC, "media", "camera", "camera-worker.ts")
    },
    outDirectory: "dist"
  },
  // What `bun run dev` (winui-svelte's attached dev run) serves the installed app the OS starts. The
  // threads: each one's whole code, the pill's included, is loaded from these sources through the dev
  // module server (loadThreadModule in entrypoints/background.ts and src/window.ts), and a saved file
  // swaps in place
  dev: {
    configFile: "vite.config.ts",
    threads: {
      main: path.join("src", "wiring", "main-thread", "start-app.ts"),
      ui: path.join("src", "wiring", "ui-thread", "run-ui.ts")
    }
  },
  hooks: {
    async "build:done"({ root, outDirectory }) {
      await copyBuildAssets({
        root,
        outDirectory,
        hasLitert: true
      });
    }
  },
  vite: {
    plugins: [aliasPlugin()],
    build: {
      rolldownOptions: {
        output: {
          // One character above U+00FF makes V8 keep the whole text in two bytes a character
          charset: "ascii",
          // winui-svelte tells controls and canvas overloads apart by the names of their classes
          // (its renderer/host/core/attributes.ts and win2d/canvas/overloads.ts)
          keepNames: true
        }
      }
    }
  }
});
