# Architecture

Gemini Live for Windows is a pill that starts a Gemini Live conversation on Win+C. A TypeScript app, one Node process, owns the engines, the hotkeys and the pill's state, and the pill itself is a Svelte window on [winui-svelte](https://github.com/avi12/winui-svelte) that the app's UI worker draws. It has three engines behind one interface: the default **no-account engine** talks to Gemini Live the way a signed-out web visitor does, the **Google account engine** is that same connection with the user's sign-in on it, and the **API key engine** talks to the public Live API directly. This document explains how the pieces fit, and why.

For setup and usage, see the [README](README.md).

## Goals and non-goals

**Goals**

- Win+C opens a conversation in about a second.
- No hidden page: the app talks to Gemini itself. The only web page it opens is Google's sign-in, in a window the user sees.
- Only Gemini's voices are heard, so the app never speaks text with a voice of its own.
- The user's Google session, when they choose one, is made by signing in inside the app.

**Non-goals**

- Not a general Gemini client. The app shows captions and links, and nothing else.
- Not affiliated with Google or Microsoft.

## System overview

```mermaid
flowchart LR
  Key["Win+C / Copilot key"] --> App
  subgraph App["Gemini Live app (app/, GeminiLive.exe)"]
    Pill["Pill controller"] --> Engine{"LiveEngine"}
    Engine --> Anon["No-account engine"]
    Engine --> GoogleEngine["Google engine"]
    Engine --> Conv["API key engine"]
    Pill <-->|"view and actions"| PillWin["Pill window (Svelte)"]
    GoogleEngine --> Anon
    Account["Google account (cookies, renewed)"] --> GoogleEngine
  end
  Anon -->|"HTTPS"| LiveG["Google's Live service"]
  GoogleEngine -->|"HTTPS: apps and links"| Text["gemini.google.com text turns"]
  Conv --> LiveSession["LiveSession (WebSocket)"]
  LiveSession --> LiveApi["Gemini Live API"]
  SignIn["Sign-in window (WebView2, visible)"] --> Account
```

The app is one Node process with a few worker threads, and all its traffic is web requests and sockets it owns. A WebView2 exists only while the user is signing in.

## Components

| Component                 | Where                                                                | Role                                                                                                                                                                                                 |
| ------------------------- | -------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Entry and single instance | `app/src/entry/`, `app/src/core/instance/`                           | The first process owns a named pipe. Later launches forward their trigger to it and exit.                                                                                                            |
| Pill (UI)                 | `pill/` (Svelte on winui-svelte); the wire in `protocol/src/view.ts` | The window the user sees: state, captions, links, the gear menu and the setup panels. It owns no session logic; it draws the `view` it is sent and reports what the user did. Runs on the UI worker. |
| Pill (controller)         | `app/src/pill/`                                                      | Owns the pill's state, builds the `view` from the engine and settings, and answers the actions. `host/` is the main thread's end of the pill link.                                                   |
| Engine interface          | `app/src/contracts/live-engine.ts`                                   | The one contract both engines satisfy: status, transcript, links, mute and start/stop.                                                                                                               |
| No-account engine         | `app/src/anonymous/`                                                 | Live over Google's own web channel, with the app's audio, and the speech service that says a chosen voice.                                                                                           |
| Google engine             | `app/src/google/engine/`, `app/src/google/shared-view.ts`            | The no-account engine's connection with the account on it, plus detours and the camera.                                                                                                              |
| Google account            | `app/src/google/account/`                                            | The sign-in as requests carry it: which cookies go where, the proof lines, and their renewal.                                                                                                        |
| Detours                   | `app/src/google/detours/`, `app/src/google/text/`                    | Ask Gemini's text path, in the same conversation, for what Live can't serve: Google apps and links.                                                                                                  |
| API key engine            | `app/src/live/`                                                      | Streams mic audio and screen frames to the public Live API over a WebSocket. Audio runs on its own worker (`app/src/media/audio/`).                                                                  |
| Sign-in window            | `app/src/google/session/sign-in/`                                    | The one WebView2, always visible: reads the cookies and who signed in, then closes with its browser.                                                                                                 |
| Updates                   | `app/src/core/updates/`                                              | Polls the repository's `docs/updates.json` at start and every six hours, downloads a newer `.msix` and checks its SHA-256, then offers "Restart to update" in the gear menu.                         |
| Messaging                 | `messaging/`                                                         | Typed envelopes for the app's own channels.                                                                                                                                                          |
| Settings and secrets      | `app/src/core/settings/`, `app/src/core/secret/`                     | Engine choice in settings. The API key is stored with DPAPI for the Windows user.                                                                                                                    |
| Lint rules                | `eslint.config.js`, `.oxlintrc.json`                                 | Enforce the code style.                                                                                                                                                                              |

## Flows

### Win+C

```mermaid
sequenceDiagram
  participant U as User
  participant K as Win+C
  participant A as App (first process)
  participant P as Pill
  participant E as Engine
  U->>K: press
  K->>A: launch with trigger (or forwarded to the running app)
  A->>P: trigger
  P->>E: start conversation (chosen engine)
  E-->>P: Status, Transcript, Links
  U->>K: press again, or the × button
  K->>P: trigger
  P->>E: dispose
```

A second launch never starts a second app. It only forwards its trigger to the running one, then exits. The app is kept resident so the next Win+C is fast.

### The pill and its controller

```mermaid
sequenceDiagram
  participant C as Pill controller (main thread)
  participant W as Pill window (UI worker)
  participant U as User
  C->>W: snapshot (whole view)
  C->>W: patch (changed fields)
  U->>W: click, type, pick
  W->>C: action
  C->>C: handle the action
```

The controller owns one state object, `view`: status, captions, links, displays, engine, update entry and the glow level. The pill never decides anything; it renders `view` and sends back actions such as mute, end, share, set engine or submit key. The first message is a `snapshot` of the whole view, every later one a `patch` of the fields that changed. The messages cross a `MessageChannel`, and both ends check each one against the same names and shapes (`protocol/src/view.ts`).
The pill runs on the UI worker, which owns the WinUI thread, since WinUI's message loop never gives its thread back.

### Google engine: one turn

```mermaid
sequenceDiagram
  participant U as User
  participant C as Google engine
  participant L as Google Live
  participant T as Gemini text turns
  U->>C: speaks (echo-cancelled mic)
  C->>L: audio and screen frames (POST)
  L-->>C: audio and transcripts of both speakers (long-poll GET)
  C-->>U: Gemini's voice and captions
  alt a Google app or a link, which Live can't serve
    C->>C: wait for Gemini to finish talking
    C->>T: the request, in Live's own conversation
    T-->>C: answer and links
    C-->>U: answer shown and said in the chosen voice
    C->>L: connect again in that conversation
  end
```

Live says which conversation a finished turn was kept in, and takes that id in its setup, so spoken and typed turns are one conversation and each knows the other. Google answers no typed turn while a spoken one is still going on, hence the wait.

### Connecting

There are three ways to connect: no account, a Google account, or an API key. The connect card offers all three, and its Google row is where the account is managed once someone is signed in. The voice card's "Add more voices" is the other way in: the card stays up and takes the account's voices at once for an account signed in before, or else once the sign-in window is done. Until then its button says that it waits, and closing the window ends the wait. Signing in runs the Google engine, no account runs the no-account engine and the key runs the API key engine.

The cards are one state machine, in `app/src/pill/flow/`:

- `flow.ts` is pure: the one open card (none, the ways to connect, the sign-in step, the key step or the voices) and the saved engine, and what each event makes of them. Opening, browsing and cancelling never change the engine; only a final choice does.
- `dispatch.ts` is the only code that changes the card. It saves the engine when the event was a choice, and lets go of what the closed card held.
- `followFlow` in `session/conversation.ts` keeps the running conversation on what the state asks for, one restart at a time. While the account's voices are tried with no account chosen, that is the Google account; cancelling goes back, and only confirming one of the added voices keeps the account.

The view, the microphone (shut while any card is open) and the "In use" tag (`menus/connect/connect-ways.ts`) are all read from that state. `flow.test.ts` tries every event from every reachable state, and `flow-walk.test.ts` presses every run of three buttons on the whole controller, slowly and at once.

### State

Whatever has a lifecycle is one explicit state, so two facts about it can't disagree. A pure step function says what every event makes of the state, one place applies it, and the rest follows from it. A test walks every reachable state with every event (`app/src/lib/state-walk.ts`).

| What                         | States                                                     | Where                                                  |
| ---------------------------- | ---------------------------------------------------------- | ------------------------------------------------------ |
| A press of the key           | starting, asked, up, leaving                               | `app/src/wiring/main-thread/triggers/press-state.ts`   |
| The open card and the engine | none, ways, sign-in, key, voices                           | `app/src/pill/flow/flow.ts`                            |
| The pill's conversation      | away, starting, running, stopped                           | `app/src/pill/session/state/session.ts`                |
| The microphone               | open, muted, held                                          | `app/src/pill/session/state/mic.ts`                    |
| The no-account session       | new, opening, open, reconnecting, ended                    | `app/src/anonymous/session/lifecycle/session-state.ts` |
| A question with no account   | none, asked, looking up, answering                         | `app/src/anonymous/session/question/question-state.ts` |
| The API key connection       | new, connecting, live, answering, leaving, ended, disposed | `app/src/live/api/connection/connection-state.ts`      |
| The Google account           | unread, read                                               | `app/src/google/account/account-state.ts`              |
| A request the text answers   | quiet, settling, working, over                             | `app/src/google/detours/request-phase.ts`              |
| The sign-in window           | closed, opening, signing in, naming                        | `app/src/google/session/sign-in/sign-in-state.ts`      |
| A conversation's audio       | idle, opening, running, broken, gone, closing, closed      | `app/src/media/audio/duplex/duplex-state.ts`           |
| An engine's sound            | going, reopening, lost, stopped                            | `app/src/live/engine/sound/sound-state.ts`             |
| The pill's window            | hidden, rising, resting, sinking                           | `pill/src/ui/window/show/show-phase.ts`                |
| The pill's fold to the orb   | unfolded, folding, folded, unfolding                       | `pill/src/ui/fold/fold-state.ts`                       |

A lone yes or no, a cache or a counter inside an algorithm stays a plain variable.

In `app/`, what happens in which order is kept by four helpers in `app/src/lib/state/`, and not by the code that uses them. The machine and the turn follow rules Svelte runs effects by, and sharing work in flight is Vite's, as named at the top of each file; the queue is a plain one. The pill window's two machines (`pill/src`) cannot import them, and apply their steps themselves.

| Helper           | Use it when                                          | What it keeps                                                                                                                                                              |
| ---------------- | ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `createMachine`  | something has a state of its own                     | One event at a time, to the end. Work started in a state carries that stay's `AbortSignal`, which is aborted the moment the machine moves on, so a late answer is dropped. |
| `createTurn`     | several machines hang together (the pill's)          | All changes land first, then what follows from them runs once.                                                                                                             |
| `createQueue`    | work must not overlap (writes to a file, one camera) | One at a time, in the order asked. Work that fails does not stop the next.                                                                                                 |
| `createInFlight` | many may ask for the same thing at once              | One run that they share; `forget()` when its answer would be out of date.                                                                                                  |

A new feature adds its states and a pure `step`, and hands them to `createMachine`. After an `await`, the only question is `signal.aborted`. `shared-only.test.ts` fails when a file starts a queue or applies a step by itself, and a `*.race.test.ts` beside a module holds the orders of events that once went wrong there.

### Google session

There is one owner of the session: `google/account/google-account.ts`, on the main thread. It loads the cookies the sign-in window left (sealed with DPAPI), sends them as a browser would, takes the ones Google renews, and asks for a renewal at most every ten minutes while in use. When Google answers as to a visitor, the conversation ends and the connect card opens on signing in again. Disconnecting deletes the saved session and the window's browser profile.

### API key engine

```mermaid
flowchart LR
  Mic["Microphone (Windows echo-cancelled)"] -->|"40 ms chunks"| LS["LiveSession"]
  Screen["Screen, about 1 frame per second"] --> LS
  LS -->|"WebSocket"| API["Gemini Live API"]
  API -->|"audio and transcripts"| Out["Speaker and pill"]
```

Mic chunks and screen frames are two producers writing to the same socket, so listening, looking and talking happen at once.

## The app (`app/`)

`app/` is the whole app in TypeScript on [winui-svelte](https://github.com/avi12/winui-svelte), the pill, engines and overlays in one process. `scripts/install.ps1` builds it: `app/` bundles into `main.js`, `window.js` and the audio, UI Automation, screen capture and camera workers, and `scripts/sea/Build-SeaExe.ps1` turns the bundled `node.exe` into `GeminiLive.exe` (a single-executable application) with `package/AppxManifest.xml` as its manifest.

```mermaid
flowchart LR
  subgraph Main["Main thread (main.js)"]
    Pipe["Single-instance pipe"] --> Relay["Trigger relay"]
    Relay --> Ctl["Pill controller"]
    Ctl --> Api["Engines: no account, Google, API key"]
    Ctl --> Media["Media: displays, capture, UIA text, OCR"]
    Ctl --> Focus["Share border control"]
    Ctl --> Upd["Update checker"]
  end
  subgraph Ui["UI worker (window.js)"]
    Pill["Pill window (Svelte)"]
    Ovl["Share border"]
    Fast["Copilot key fast path"]
    Goog["Google sign-in window"]
  end
  Audio["Audio worker (audio-worker.js)"]
  Ctl <-->|"pill: view and actions"| Pill
  Focus <-->|"overlays"| Ovl
  Ctl <-->|"google: sign-in"| Goog
  Fast -->|"entry: key presses"| Relay
  Api --> Audio
```

_Four `MessageChannel`s join the two threads, one per concern, and each carries a typed protocol. The main thread owns the state and the decisions; the UI worker owns everything that needs the window thread._

- **Why two threads.** WinUI's message loop never gives its thread back, and a `WebView2` control, a window and a global hotkey all belong to the thread that made them. So the pill window, the overlays, the Copilot key's hidden window and the Google sign-in window live on the UI worker. The pill controller, settings, media and every engine stay on the main thread, which is never blocked by painting.
- **Only signing in crosses the link.** `google/remote/sign-in-link.ts` asks the UI worker for the sign-in window and brings back the cookies and who signed in.
- **One engine contract.** `contracts/live-engine.ts` is what the pill controller sees of every engine, including `useCamera`. The controller subscribes to the running engine, so nothing about the camera is global.
- **Shared wire types.** `protocol/` holds what more than one package reads: the pill's `view` and `PillAction` schemas, the window messages, the Google session's cookie names and URLs, and the screen's text. The window's own abilities (`bringToFront`, `moveBy`) travel on the pill's link and are answered on the UI worker (`pill/host/window/window-abilities.ts`).
- **Composition is in `wiring/`.** `main.ts` and `window.ts` are three lines each. `wiring/main-thread/start-app.ts` claims the instance, starts the Windows App SDK, builds the controller and launches the UI worker; `wiring/ui-thread/start-ui.ts` mounts the pill and starts the rest of the UI worker's parts, each failing alone.

| Folder (`app/src/`) | Role                                                                                                                              |
| ------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `wiring/`           | Builds the controller and the UI worker's parts over the real devices and links.                                                  |
| `contracts/`        | The engine and monitor types every part agrees on.                                                                                |
| `pill/`             | The pill controller: state, captions, the view, the actions; the main thread's end of the pill link.                              |
| `anonymous/`        | The direct Live connection, its voices and its speech; the no-account engine.                                                     |
| `google/`           | The Google engine on that connection: the account, detours and text turns, the sign-in window and its link.                       |
| `live/`             | The API key engine over the public Live API.                                                                                      |
| `media/`            | Displays, screen capture, screen text (UI Automation, OCR as the fallback), camera, and the audio graph on its own worker thread. |
| `overlays/`         | The share border, and the controller's end of its link.                                                                           |
| `core/`             | Settings, secrets, the log, updates, the single-instance pipe.                                                                    |
| `entry/`            | How the process starts and hears the Copilot key: activation, DPI, the fast path.                                                 |
| `win32/`, `lib/`    | Win32 binding helpers, and the small shared utilities.                                                                            |

**Not proven without a packaged run on a real screen:** that the Copilot key's fast path is posted to the hidden window (checklist in `entry/index.ts`, spike in `scripts/Register-FastPathSpike.ps1`), that the SEA executable keeps its package identity and its per-monitor DPI, and that the share border behaves on the UI worker's message pump. The unit tests cover each part and each link.

## Key decisions

- **Gemini speaks, the app never does.** The app has no voice of its own, so the user always hears Gemini's voice, for a detour's answer and for a chosen voice alike: Live's setup has no voice field, so `app/src/anonymous/speech/` has Gemini's own speech service say the words of Live's reply, a sentence at a time, with plain web requests and no page. Each sentence reads the chosen voice as it starts, which is what lets the voice change in the middle of a conversation.
- **One engine interface.** Every engine raises the same events, and the pill doesn't know which one is running. The API engine has no text turns, so its `Links` event is empty.
- **The pill's markup is Svelte, its logic stays on the main thread.** The UI is declarative and reads one `view`; engines, capture and settings stay in the controller, so the window can be rebuilt without touching a conversation.
- **Direct requests, not hidden pages.** The Google engine used to run Gemini's web client in a hidden WebView2. Asking the server directly costs no browser process, needs no injected script, and gives both of Google's engines one connection, one audio path and one way to choose a voice. What it gave up is switching lights: Google Home's page asks for a passkey, which only a person can answer.
- **Typed messages on every channel.** Each channel has a protocol map keyed by an enum, so a message name is written once and both ends use the same literal.
- **Detours instead of prompt hacks.** Live can't reach Google apps or serve links, so the app asks Gemini's text path and shows the result. See [the Google apps note](docs/google-apps-in-live.md).
- **The tones are Google's own.** A short sound says when Gemini begins to listen and when it stops. The app reads both files from Google's static host the first time and keeps them in its data folder; they are not in this repository. Reconnecting, muting and opening a card stay quiet. See `app/src/media/audio/tones/tone-file.ts`.
- **Captions come from the wire.** Live's own messages carry the words of both speakers, each marked with who spoke. See [the transcript note](docs/live-transcript-wire.md).

## Known limits

- The no-account and Google engines depend on the protocol of Gemini's web client, which Google can change without notice.
- Google doesn't offer the Google engine for this use, and the account may be suspended. The README warns about this.
- Google-app requests in Live are refused on Google's side. Detours handle them, but Live's voice can still answer first.

## Build and run

```mermaid
flowchart LR
  App["app/ (build.ts)"] -->|"app/dist"| Layout["build/layout"]
  Pill["pill/ (with pill/fonts)"] --> App
  Node["node.exe (Get-Node.ps1)"] -->|"Build-SeaExe.ps1"| Exe["GeminiLive.exe"]
  Exe --> Layout
  Layout --> MSIX["MSIX package"]
  MSIX --> Install["scripts/install.ps1"]
```

`scripts/install.ps1` builds the app (with its pill), lays it out in `build\layout`, then packages and installs them. Its `-Mode` switches between a signed local install (`Signed`), an unsigned development register (`Register`), the release files (`Release`) and a layout with nothing installed (`Stage`). See the README's "Build from source" section for the commands.

### Packaging

The installed app does not rely on anything the machine happens to have:

- **Node ships inside the package.** `app/dist` holds `main.js`, `window.js` and the workers, the native `@microsoft/dynwinrt` module, the Windows App SDK bootstrapper and the compiled styles. `Build-SeaExe.ps1` injects the entry into a copy of `node.exe` and writes `GeminiLive.exe` beside them, so the app never looks for Node on `PATH`. Machines mostly have no Node, or the wrong one, so bundling is the only way the app always starts. It costs about 90 MB more per package.
- **One Node version.** `bundledNodeVersion` in `package/build-config.json` is the only place it is written, and `minimumWindowsVersion` beside it is the only place for the Windows floor. `scripts/sea/Get-Node.ps1` downloads that win-x64 zip from nodejs.org, checks its SHA-256 against the release's `SHASUMS256.txt` and the signature on `node.exe`, and caches `node.exe` and Node's MIT license in `build/node/<version>`. `install.ps1` copies the license into the layout as `node-LICENSE.txt`.
- **The Windows App SDK 2.7 runtime is a package dependency.** The manifest declares `Microsoft.WindowsAppRuntime.2` with a minimum of 2.7.0.0, since the pill's WinUI runs on it. A newer 2.x satisfies it. Windows does not fetch a sideloaded package's dependencies, so `scripts/Install-WindowsAppRuntime.ps1` installs the runtime first, from the manifest's own name and version: it downloads Microsoft's installer for that release and runs it only if its signature is valid and names Microsoft Corporation. `install.ps1` calls it for a local install, and `Install-GeminiLive.ps1` for a release, which ships the script beside the package.
- **Updates need nothing extra on an installed copy.** The runtime is already there from the first install, so App Installer updates the package in place. A release that raises the dependency's minimum needs the runtime installed by `Install-GeminiLive.ps1` first.

## Code layout

```
app/                   the whole app in TypeScript on winui-svelte (src/main.ts, src/window.ts; src/wiring/ builds it)
  src/core/            settings, secrets, log, updates, single instance
  src/entry/           activation, DPI, the Copilot key fast path, the SEA stub
  src/pill/            the pill controller and its link
  src/anonymous/       the direct Live connection and the no-account engine
  src/google/          the Google engine: account, detours, text turns, sign-in window
  src/live/            the API key engine
  src/media/           displays, capture, screen text, camera, audio
  src/overlays/        share border
pill/                  the pill's UI: Svelte on winui-svelte (src/, dev/, fonts/)
protocol/              shared by the packages: the pill view and actions, the Google session, the screen's text
messaging/             typed message envelopes shared across channels
docs/                  design notes on Google apps and the Live wire
scripts/               install and release scripts, and the Node and Windows App SDK runtime fetchers
package/               MSIX manifest, icons and build-config.json
```

## Glossary

- **Live**: Gemini's real-time voice conversation mode.
- **Detour**: a request the app answers through Gemini's text path, instead of through Live.
- **UI worker**: the thread that owns the WinUI message loop and draws the pill. The main thread sends it the `view` and receives the user's actions.
- **View**: the one state object the pill controller owns and the pill renders, sent as a snapshot and then patches.
