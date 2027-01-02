# Gemini Live for Windows

Press **Win+C** (or the Copilot key) and Gemini Live starts listening and sees the display you were working on. Talk over it any time, pick another display (or your webcam) from the flyout, and press Win+C again (or ×) to end.

Created by [Avi](https://avi12.com).

![The Gemini Live pill above the taskbar, listening](https://github.com/user-attachments/assets/351a125b-061b-47f5-931e-a8cbb5196957)

## Demonstration

https://github.com/user-attachments/assets/46c1a0e1-f0db-4c0c-8835-ba38f46a29fb

> [!NOTE]
> Out of the box Gemini Live needs **no account**: it talks to Gemini the way a signed-out visitor to gemini.google.com does, so there is nothing to sign in to. That is not an interface Google documents, and Google can change or limit it, for example with a robot check on a connection that makes many requests; the pill then says so and offers the other ways.

> [!WARNING]
> Connecting **a Google account** makes Gemini Live ride your Gemini subscription through Google's own web client, which Google doesn't offer for this use. **Google may suspend or ban an account that uses it.** If you'd rather not risk your account, stay with no account, or use [your own Gemini API key](#use-your-own-api-key-instead) - the official, public Live API.

## Requirements

- Windows 11 23H2 or newer, up to date, so it has the **Customize Copilot key on keyboard** setting that lets you choose what Win+C opens
- Nothing else to connect. Optionally a Google account you use Gemini with (Google apps, memory), or your own Gemini API key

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

Press Win+C. Gemini Live starts at once with **no account**: you can talk, share your screen and choose Gemini's voice, with no Google apps. Nothing has to be set up first.

There are two ways to add more:

| Way            | Where                                        | Adds                                                                                                               |
| -------------- | -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| No account     | The start                                    | Nothing to set up. Ten voices, no Google apps, no memory between turns.                                            |
| Google account | Gear › **Account** › **Sign in with Google** | Thirteen voices, Google apps, links, the camera and memory of the conversation. It is kept in your Gemini history. |
| API key        | Gear › **Account** › **Use an API key**      | Google's public Live API, with your own key, not tied to your account.                                             |

The gear's **Account** card shows the way Gemini Live is connected by, tagged **In use**. Press a way to open its steps and press it again to close them (**Back** leaves things as they are). Once you are signed in, the Google row reads **Google account**: press it to go on with the account, **Switch account** or **Disconnect**.

Updating from a version that was signed in with Google keeps it: the saved sign-in is used again. If Google no longer takes it, the card opens on signing in, and **No account** is one step back. Signing out of Google returns to no account. If Google's robot check pauses no-account Live, the pill says so, and a Google account or an API key still works.

To pick a microphone or speaker, click the gear, then **Microphone** or **Speaker**. A choice is used at once. While the voices or **Account** are open, the microphone is off; it comes back on by itself when you return to the conversation, unless you had muted it.

To change the voice, click the gear and choose **Choose Gemini's voice**. Press a voice to hear it and **Confirm** to keep it. With no account the conversation goes on: the next sentence is in the new voice. **Default** is the voice Gemini Live speaks in by itself. The list is saved, and fetched from Google again when you open it a day or more later; the button at its top right fetches it right away.

#### Sign in with Google

Uses your Gemini subscription, with nothing to install. Sign in from the **Account** card, or while choosing a voice: press **Add more voices** and sign in in the window that opens. It closes by itself, and the list gains Flare, Glow and Polaris. If you are still signed in from before, pressing it adds them right away. Confirming one of them switches Gemini Live to your account; **Cancel**, or any other voice, leaves it as it was. To switch account or disconnect, click the gear › **Account** › **Google account**. Those three voices are made for English: in other languages they may sound like another voice. **No account** leaves the account alone: it lists the ten public voices, and if you had picked one of those three, it speaks in **Default** until you are back on the account.

#### Use an API key

No Google account: your own key with Google's public Live API. See [your own API key](#use-your-own-api-key-instead).

### Updates

The app reads a small manifest this repository hosts (`docs/updates.json`: the version, the package's URL and its SHA-256) at start and every six hours. When it names a newer release, the app downloads the package in the background and checks it against the hash, then the gear menu offers **Restart to update**. That opens the package in Windows' App Installer, where you choose Update. **Check for updates** in the same menu looks right away, and **Check for updates automatically** turns the looking, and every connection it makes, off. The release must be signed with the same certificate as your install.

To publish one: `.\scripts\install.ps1 -Mode Release`, attach `build\release\GeminiLive-<version>.msix` to the GitHub release `v<version>`, then `.\scripts\Write-UpdateManifest.ps1 -Package build\release\GeminiLive-<version>.msix` and push `docs/updates.json`. Until that push, installed copies see no update.

## Use your own API key instead

Open the pill (Win+C), click the gear, choose **Account**, then **Use an API key**. Paste the key and press Enter or **Done**. It is checked with Gemini Live and kept only once Gemini Live accepts it. Choosing **Use an API key** again replaces it. Switch back to no account at any time by choosing it on the same card.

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

- **No hidden pages.** Every engine is plain web requests and sockets from the app itself. The one web page the app ever opens is Google's sign-in, in a window you see, and its browser closes with it.
- **Google account engine.** The no-account connection below, with your sign-in on it. Google then keeps the conversation, so Gemini remembers it from turn to turn.
  - **Google apps and links:** Live itself can't reach Calendar, Gmail, Keep or Tasks, and can only speak an address. Such a request is asked as text in the same conversation; the answer is shown, with its links, and said in the chosen voice, and Live goes on knowing it.
  - **Camera:** the webcam's picture can be shared in place of the screen.
- **Signing in with Google.** The sign-in window hands its session to the app, which keeps it encrypted for your Windows user, renews it while it is in use, and deletes it, with the window's own browser files, on **Disconnect**.
- **No-account engine (the default).** Gemini's own Live service, asked over HTTPS the way gemini.google.com does for a signed-out visitor: no cookies, no browser, no key. The page's public values are read once and kept for ten minutes, and the audio runs on the app's own devices like the key engine's. Live itself speaks in one voice, so for a chosen voice each sentence of its reply is said by the speech service behind Gemini's own Listen button, also with no account; if that fails, the sentence is heard in Live's own voice. There are no Google apps. Google drops a signed-out connection after nearly every reply, so the app opens the next one itself in a fraction of a second; you can keep talking, but each question starts fresh, without what was said before. A robot check or a sign-in wall from Google ends it with a plain message and is never worked around.
- **API key engine (gear › Account › Use an API key).** The public Gemini Live API over a WebSocket, with Windows' echo-cancelled audio (default microphone) and about one JPEG screen frame per second. No browser or Google account involved.

## Build from source

Needs the Windows 10 SDK (for `makeappx` and `signtool`), Node 24 and Bun. Node is also what the installed app runs on: the install script downloads the Node version in `package\build-config.json` (checked against nodejs.org's SHA-256) into `build\node` and turns its `node.exe` into `GeminiLive.exe`. It also installs the Windows App SDK 2.7 runtime if it is missing.

```powershell
bun install
bun run --filter @gemini-live/app build   # type-check and build the app and its pill into app\dist
.\scripts\install.ps1                  # build, sign with a local certificate, install; a running app is left alone and updates when it next starts
.\scripts\install.ps1 -Mode Register   # unsigned dev-mode install for fast iteration, with the app closed
.\scripts\install.ps1 -Mode Release    # the release files, in build\release
.\scripts\install.ps1 -Mode Stage      # lay out the package, install nothing
```

The app in `app/` is one Node process (`GeminiLive.exe`, a single-executable application), with a main thread for the logic and a UI worker for the windows. See [the architecture note](ARCHITECTURE.md#the-app-app).

Windows only lists signed providers in the Copilot key setting, so use the default mode to try Win+C.

| Path         | What                                                                                                                                                                 |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `app/`       | the whole app in TypeScript on [winui-svelte](https://github.com/avi12/winui-svelte): `src/main.ts` and `src/window.ts` are its two threads, `src/wiring/` builds it |
| `pill/`      | the pill's UI in Svelte on winui-svelte, with its fonts in `pill/fonts`                                                                                              |
| `protocol/`  | what the pill and the app share: the pill's view and actions, the Google session and the screen's text                                                               |
| `messaging/` | typed messaging, in [@webext-core/messaging](https://webext-core.aklinker1.io/messaging/)'s protocol-map style, for the app's own channels                           |
| `package/`   | the MSIX manifest, assets, and `build-config.json` (the Node version and the minimum Windows)                                                                        |
| `scripts/`   | the install and release scripts                                                                                                                                      |

### Hot reload for the pill

```powershell
bun run dev                                  # the installed app, served from the repo's source: Win+C opens it, and saving a .svelte, .ts or .css file updates it in place
bun run dev -- --mock                        # open the pill on a mock host instead, with no app running
bun run dev -- --mock --scenario keyPrompt   # start the mock on another scenario
```

**Against the installed app.** Windows starts the installed app (Win+C), so `bun run dev` launches nothing: it runs winui-svelte's attached dev run (`startDev({ attach: true })` in `pill/dev/attach/watch-app.ts`), which serves the app's two threads (`dev.threads` in `app/winui.config.ts`) over a named pipe and publishes them in `%LOCALAPPDATA%\winui-svelte\dev\<app id>.json`. An app that starts while the file is there loads its main and UI threads from the repo's source (`loadThreadModule` in `app/entrypoints/background.ts` and `app/src/window.ts`), so a saved file swaps in place with the app's state kept. An app already running when `bun run dev` starts is taken over in place if `scripts\install.ps1` installed it, since a local install ships its threads in winui-svelte's runner format; a release keeps its bundle until it next starts. When `bun run dev` stops (Ctrl+C) the file goes, or its process is dead and it is ignored, and the app runs its bundle again the next time it starts.

**Mock.** The pill's real entry (`pill/src/mount.ts`) runs on winui-svelte's dev server, and `pill/dev/` stands in for the app: it serves the view over the same state protocol, so no app needs to be running. Scenarios (`pill/dev/mock/scenario-views.ts`): idle, listening, captions, longCaptions, gearMenu, displayMenu, keyPrompt, updateAvailable, cameraShared, connectCard, signedIn. In an interactive terminal press a number key to pick one, or `n` / `p` for next / previous; Ctrl+C closes the pill. The gear menu opens with a click, and its items come from the gearMenu scenario. Actions the pill sends are printed to the terminal and change nothing.

### Lint

```powershell
bun run dev:lint   # fallow, oxlint + ESLint, stylelint, svelte-check, and the tests
bun run svelte:check                              # type-check the pill's and the app's Svelte and TypeScript
bun run test                                      # the app's, pill's and protocol's tests (Node's test runner)
```

The code follows the youtube-time-manager setup: oxlint for logic, ESLint for layout, fallow for dead code and complexity. A pre-commit hook runs them on staged files.

## Debugging

- Log: `%LOCALAPPDATA%\GeminiLive\log.txt`.
- Create `%LOCALAPPDATA%\GeminiLive\debug.flag` to turn on DevTools for the sign-in window and to keep the overlays visible in screenshots.
- Also create `%LOCALAPPDATA%\GeminiLive\debug-port.flag` (or set `GEMINI_LIVE_DEBUG_PORT`) to open a CDP port on that window, on a free port. Google refuses to sign in to a browser that exposes one, so leave it off to sign in.

## License

[Apache License 2.0](LICENSE). Forks and other redistributions must keep the [NOTICE](NOTICE) file and credit [Avi](https://avi12.com) in their documentation and in any about or credits screen.

Not affiliated with Google or Microsoft.
