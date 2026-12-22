# Gemini Live for Windows

Press **Win+C** (or the Copilot key) and Gemini Live starts listening and sees the display you were working on. Talk over it any time, pick another display (or your webcam) from the flyout, and press Win+C again (or ×) to end.

Created by [Avi](https://avi12.com).

![The Gemini Live pill above the taskbar, listening](https://github.com/user-attachments/assets/351a125b-061b-47f5-931e-a8cbb5196957)

## Demonstration

https://github.com/user-attachments/assets/46c1a0e1-f0db-4c0c-8835-ba38f46a29fb

> [!WARNING]
> By default, Gemini Live rides your Gemini subscription through Google's own web client, which Google doesn't offer for this use. **Google may suspend or ban an account that uses it.** If you'd rather not risk your account, switch to [your own Gemini API key](#use-your-own-api-key-instead) - the official, public Live API.

## Requirements

- Windows 11 23H2 or newer, up to date, so it has the **Customize Copilot key on keyboard** setting that lets you choose what Win+C opens
- A Google account you use Gemini with, or your own Gemini API key
- Only for the browser extension way of connecting: a Chromium browser (Chrome, Edge, Brave…) that can sideload an extension in Developer mode, signed in to that account

Nothing else to install by hand: the package carries its own Node, which the app runs on (about 90 MB of the download) and the install script adds the Windows App SDK 2.7 runtime if your PC lacks it.

## Install

Download the files from the [latest release](https://github.com/avi12/gemini-live-for-windows/releases/latest).

### The app

1. Put `GeminiLive-<version>.msix`, `GeminiLive.cer`, `Install-GeminiLive.ps1` and `Install-WindowsAppRuntime.ps1` in one folder.
2. In that folder, run:
   ```powershell
   powershell -ExecutionPolicy Bypass -File .\Install-GeminiLive.ps1
   ```
   The release is signed with a self-signed certificate, so the first install asks once (UAC) to trust it. If the Windows App SDK 2.7 runtime is missing, the script first installs it from Microsoft's installer, which it runs only when the signature is Microsoft's. Later versions install over it and keep your microphone permission.
3. **Set it as Win+C.** The script opens the Settings page that has **Customize Copilot key on keyboard**: Settings › Bluetooth & devices › Keyboard (on older Windows builds, Settings › Personalization › Text input). Open its dropdown, choose **Open an app**, then pick **Gemini Live**. That setting covers both the Copilot key and Win+C.

### Connect Gemini

Press Win+C. While Gemini Live has nothing to connect with, the pill shows a card with three ways, one open at a time. Press a way to open its steps and press it again to close them. The way Gemini Live is connected by is tagged **In use**. To change it later, click the gear and choose **Set up Gemini authentication** (**Back** leaves things as they are).

#### Sign in with Google

Uses your Gemini subscription, with nothing to install. Press **Continue with Google** and sign in in the window that opens. It closes by itself, and the card shows your name and picture. Press **Continue to Gemini Live**, or **Switch account**.

#### Sideload the extension

Uses the Google account a Chromium browser is signed in to: the extension hands the app that session. It comes with the app, and this way is listed only when a Chromium browser is installed.

1. Press **Open the extensions page**.
2. On that page, turn on **Developer mode** (top right).
3. Drag the **Gemini Live extension** folder from the app onto the page.

When a screen reader is running, the steps are instead: **Copy folder path**, **Open the extensions page**, then turn on Developer mode, choose **Load unpacked** and paste the path into the folder picker.

If the extension connects while the steps are open, they close and Gemini starts by itself. If it is connected already, press **Continue to Gemini Live**.

Use it in one browser at a time. Adding it to another browser turns the earlier one off.

App updates change that folder, and the extension reloads itself to match.

The release also attaches the extension as a `.zip` and a signed `.crx`. Those don't update by themselves, and on Windows, Chrome may turn off a `.crx` that didn't come from the Chrome Web Store.

Stay signed in to Google in that browser. If you sign out there, Gemini Live waits until you sign back in.

#### Use an API key

No Google account, and no extension. See [your own API key](#use-your-own-api-key-instead).

### Updates

The app reads a small manifest this repository hosts (`docs/updates.json`: the version, the package's URL and its SHA-256) at start and every six hours. When it names a newer release, the app downloads the package in the background and checks it against the hash, then the gear menu offers **Restart to update**. That opens the package in Windows' App Installer, where you choose Update. **Check for updates** in the same menu looks right away, and **Check for updates automatically** turns the looking, and every connection it makes, off. The release must be signed with the same certificate as your install.

To publish one: `.\scripts\install.ps1 -Mode Release`, attach `build\release\GeminiLive-<version>.msix` to the GitHub release `v<version>`, then `.\scripts\Write-UpdateManifest.ps1 -Package build\release\GeminiLive-<version>.msix` and push `docs/updates.json`. Until that push, installed copies see no update.

## Use your own API key instead

Open the pill (Win+C), click the gear, choose **Set up Gemini authentication**, then **Use an API key**. Paste the key and press Enter or **Done**. It is checked with Gemini Live and kept only once Gemini Live accepts it. Choosing **Use an API key** again replaces it. Switch back to your Gemini subscription at any time by choosing one of the Google ways on the same card.

The key is stored encrypted for your Windows user (DPAPI). A `GEMINI_API_KEY` environment variable, if set, takes precedence.

Usage is billed to the key's Google Cloud project under the [Gemini API pricing](https://ai.google.dev/gemini-api/docs/pricing); the free tier works, with lower rate limits.

### Create a key in the web UI

The quickest route is [Google AI Studio › API keys](https://aistudio.google.com/apikey) › **Create API key**. AI Studio sets up everything the key needs, including the service account it's bound to.

The Gemini API now rejects unrestricted keys, and new Gemini keys must be bound to a service account ([details](https://ai.google.dev/gemini-api/docs/api-key)). To make one in the Google Cloud console instead:

1. Open the [Google Cloud console](https://console.cloud.google.com/) and create a project (or pick an existing one) from the project picker at the top.
2. Go to **APIs & Services › Library**, search for **Gemini API** (`generativelanguage.googleapis.com`) and click **Enable**.
3. Go to **IAM & Admin › Service accounts › Create service account**, name it (e.g. `gemini-live`) and click **Done**.
4. Go to **APIs & Services › [Credentials](https://console.cloud.google.com/apis/credentials) › Create credentials › API key**.
5. Under **API restrictions**, choose **Restrict key** and tick **Generative Language API**.
6. Tick **Authenticate API calls through a service account**, click **Select a service account**, and pick the one from step 3.
7. Click **Create**, copy the key from the **API key created** dialog, and paste it into Gemini Live.

Use this key only for Gemini. Google's docs warn that a key shared with other APIs breaks Gemini once it's restricted to them.

### Create a key with gcloud

With the [gcloud CLI](https://cloud.google.com/sdk/docs/install) installed, in PowerShell:

```powershell
gcloud auth login
gcloud projects create gemini-live-<something-unique>   # or skip and use an existing project
gcloud config set project gemini-live-<something-unique>

gcloud services enable generativelanguage.googleapis.com apikeys.googleapis.com
$project = gcloud config get-value project
gcloud iam service-accounts create gemini-live --display-name="Gemini Live for Windows"

gcloud beta services api-keys create --display-name="Gemini Live for Windows" `
  --api-target=service=generativelanguage.googleapis.com `
  --service-account="gemini-live@$project.iam.gserviceaccount.com"

$keyName = gcloud services api-keys list --filter="displayName='Gemini Live for Windows'" --format="value(name)"
gcloud services api-keys get-key-string $keyName --format="value(keyString)"
```

The last command prints the key. `--api-target` restricts it to the Gemini API and `--service-account` binds it, like steps 5 and 6 above. Binding needs the `beta` command, and your account needs the **Service Account User** and **Service Account API Key Binding Admin** roles on the project.

## How it works

- **Google account engine (default).** The real Gemini web client (`gemini.google.com/glic`, the one behind Gemini in Chrome) runs in a hidden WebView2. It owns the mic, echo cancellation, the Live connection and Gemini's voice.
  - **Pictures:** it pulls screen stills from the app, a fresh one each second. The app announces the screen under a new tab id each time, since the client sends one picture per tab id.
  - **Text:** each picture comes with an exact text copy of the foreground window, read through UI Automation, so small text Gemini can't make out in the picture still reaches it word for word.
  - **Recovery:** a Live that breaks is retried with Gemini's own _Try again_, then reloaded, up to three times in ten minutes.
- **Signing in with Google.** The sign-in window shares the hidden Gemini page's WebView2 profile, so that page holds the session and keeps it fresh itself. A copy is kept encrypted for your Windows user.
- **Your browser's Google session.** The companion extension pushes the session over a loopback WebSocket whenever Google rotates it. While the extension is connected the app never rotates the cookies itself, so your browser stays the only owner of the session.
  - The socket has no fixed port. The app listens on a free one each run and hands it out, with a fresh token, through a native messaging host (`GeminiLiveHost.exe`). The browser lets only this extension's ID talk to that host.
  - The extension sends cookies only after the app greets it with that token.
- **API key engine (gear › Set up Gemini authentication › Use an API key).** The public Gemini Live API over a WebSocket, with Windows' echo-cancelled audio (default microphone) and about one JPEG screen frame per second. No browser, extension or Google account involved.

## Build from source

Needs the Windows 10 SDK (for `makeappx` and `signtool`), Node 24 and Bun. Node is also what the installed app runs on: the install script downloads the Node version in `package\build-config.json` (checked against nodejs.org's SHA-256) into `build\node` and turns its `node.exe` into `GeminiLive.exe`. It also installs the Windows App SDK 2.7 runtime if it is missing.

```powershell
bun install
bun run --filter @gemini-live/app build   # type-check and build the app and its pill into app\dist
.\scripts\install.ps1                  # build, sign with a local certificate, install
.\scripts\install.ps1 -Mode Register   # unsigned dev-mode install for fast iteration
.\scripts\install.ps1 -Mode Release    # the release files, in build\release
.\scripts\install.ps1 -Mode Stage      # lay out the package, install nothing
```

The app in `app/` is one Node process (`GeminiLive.exe`, a single-executable application), with a main thread for the logic and a UI worker for the windows. `-HostExe Copy` (the default) ships the browsers' native messaging host as a second copy of that exe, `GeminiLiveHost.exe`; `-HostExe Shared` points the host at `GeminiLive.exe` instead. See [the architecture note](ARCHITECTURE.md#the-app-app).

Windows only lists signed providers in the Copilot key setting, so use the default mode to try Win+C. The release mode signs the extension's `.crx` with `keys\chrome.pem`, which git ignores; the extension's ID comes from that key.

| Path         | What                                                                                                                                                                                                          |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`       | the whole app in TypeScript on [winui-svelte](https://github.com/avi12/winui-svelte): `src/main.ts` and `src/window.ts` are its two threads, `src/host.ts` the native messaging host, `src/wiring/` builds it |
| `pill/`      | the pill's UI in Svelte on winui-svelte, with its fonts in `pill/fonts`                                                                                                                                       |
| `protocol/`  | what the pill, the app, the bridges and the extension share: the pill's view and actions, the extension link, the Google session and the picture payloads                                                     |
| `bridge/`    | the TypeScript injected into the hidden Gemini and Google Home pages (`glic/`, `home/`, `shared/`), built into `bridge/dist`                                                                                  |
| `extension/` | the companion browser extension (WXT)                                                                                                                                                                         |
| `messaging/` | typed messaging, in [@webext-core/messaging](https://webext-core.aklinker1.io/messaging/)'s protocol-map style, shared by the bridges, the extension and the app                                              |
| `package/`   | the MSIX manifest, assets, and `build-config.json` (the Node version and the minimum Windows)                                                                                                                 |
| `scripts/`   | the install and release scripts                                                                                                                                                                               |

### Hot reload for the pill

```powershell
bun run dev                                  # the installed app, served from the repo's source: Win+C opens it, and saving a .svelte, .ts or .css file updates it in place
bun run dev -- --mock                        # open the pill on a mock host instead, with no app running
bun run dev -- --mock --scenario keyPrompt   # start the mock on another scenario
```

**Against the installed app.** Windows starts the installed app (Win+C), so `bun run dev` launches nothing: it runs winui-svelte's attached dev run (`startDev({ attach: true })` in `pill/dev/attach/watch-app.ts`), which serves the app's two threads (`dev.threads` in `app/winui.config.ts`) over a named pipe, rebuilds the page bridges on save (`dev.builds`, from `bridge/vite-builds.ts`), and publishes all of it in `%LOCALAPPDATA%\winui-svelte\dev\<app id>.json`. Beside it, `bun run dev` rebuilds the extension with WXT on every save. An app that starts while the file is there loads its main and UI threads from the repo's source (`loadThreadModule` in `app/entrypoints/background.ts` and `app/src/window.ts`), so a saved file swaps in place with the app's state kept; its bridges and extension follow their dev builds too. An app already running when `bun run dev` starts keeps its bundle until it next starts. When `bun run dev` stops (Ctrl+C) the file goes, or its process is dead and it is ignored, and the app runs its bundle again the next time it starts.

**Mock.** The pill's real entry (`pill/src/mount.ts`) runs on winui-svelte's dev server, and `pill/dev/` stands in for the app: it serves the view over the same state protocol, so no app needs to be running. Scenarios (`pill/dev/mock/scenario-views.ts`): idle, listening, captions, longCaptions, gearMenu, displayMenu, keyPrompt, updateAvailable, cameraShared, extensionNeeded, extensionSetup. In an interactive terminal press a number key to pick one, or `n` / `p` for next / previous; Ctrl+C closes the pill. The gear menu opens with a click, and its items come from the gearMenu scenario. Actions the pill sends are printed to the terminal and change nothing.

### Lint

```powershell
bun run dev:lint   # fallow, oxlint + ESLint, stylelint, svelte-check, and the tests
bun run svelte:check                              # type-check the pill's and the app's Svelte and TypeScript
bun run test                                      # the app's, pill's, protocol's and bridges' tests (Node's test runner)
```

The code follows the youtube-time-manager setup: oxlint for logic, ESLint for layout, fallow for dead code and complexity. A pre-commit hook runs them on staged files.

## Debugging

- Log: `%LOCALAPPDATA%\GeminiLive\log.txt`.
- Create `%LOCALAPPDATA%\GeminiLive\debug.flag` to turn on DevTools for the hidden pages and to keep the overlays visible in screenshots.
- Also create `%LOCALAPPDATA%\GeminiLive\debug-port.flag` (or set `GEMINI_LIVE_DEBUG_PORT`) to open a CDP port on each hidden page, on a free port the log names (`glic: devtools on localhost:<port>`). Google refuses to sign in to a browser that exposes one, so sign in first, or leave it off.

## License

[Apache License 2.0](LICENSE). Forks and other redistributions must keep the [NOTICE](NOTICE) file and credit [Avi](https://avi12.com) in their documentation and in any about or credits screen.

Not affiliated with Google or Microsoft.
