# Google apps (Calendar, Keep, Tasks, Gmail) from Gemini Live

What each surface can do was investigated on 2026-10-06 against Google's web client
(`gemini.google.com/glic`, build `BardChatUi.en_US.0hoJcIFXMQI.2018`), signed in, in a browser. The app
ran that client in a hidden page then. Since 2027-01-01 it makes the same requests itself, over plain
HTTPS.

## Verdict

| Surface (same account) | Google apps?                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------------ |
| **Text** turn          | **Yes.** "Connected to Google Calendar": read events, created and deleted an event                           |
| **Live** turn          | **No.** "I don't have access to your personal Google Calendar" (sometimes stalls on "Let me take a look...") |

Nothing the client sends turns apps on in Live. The Live backend (`geminiweb-pa/v1/processSession`)
just isn't given the Workspace tools for this client. **So the app takes a detour:** it asks the request
as a text turn in Live's own conversation, then goes on with Live.

## How the app does it (proven 2027-01-01)

1. It spots a request for a Google app or a link in the Live transcript (`app/src/google/detours/`).
2. It waits for Gemini to finish talking. A text turn asked while a spoken turn is still going on does not
   answer until it times out (60 s).
3. It posts the request to `StreamGenerate` with Live's conversation id (`app/src/google/text/ask-gemini.ts`;
   the answer is read by `text-answer.ts`).
4. It shows the answer and its links, and has it said in the chosen voice.
5. It connects Live again in that conversation. Each side knows what the other said.

The requests are described in [the Live wire note](live-transcript-wire.md).

## What gates it (and what doesn't)

- **Host capabilities** (what the browser tells Google's page it can do). None names apps or connectors
  (Chromium `glic_api_generated.ts` `HostCapability`, 0..19). Claiming Chrome 150 and
  `[2,3,7,8,12,14,16,17,18]` instead of `[3,7,8]` did not change the Live answer or the Live setup message.
- **Live setup message** (first `processSession` frame):
  `[[2,"<modeId>","en"],ts,…,[null,null,[[4,28,1,3],[4,1]],[uuid]],null,[]]`, then context frames
  for location, focused tab and audio config. It has no tools, extensions or apps field, and nothing
  derived from host capabilities or the Chrome version.
- **Apps are server-side and account-scoped.** The bundle knows the tool ids (`google_calendar`,
  `keep`, `reminder`, `workspace_tool`, `gmail_bard`, `google_reminders`, …) only for the
  "Apps" list UI and server flags (`45761586`, …). The text path turns them on per request on the
  server. The account already has them on, because text works with no change.
- **`CHROME_TOOLS` (16) is text-only too.** A host `tools()` with `getChromeTools` / `executeTool` is
  loaded by `GlicToolsService` and attached to _text_ requests (`ClientFunctionCallOpExecutor`). In
  Live, a test tool `get_secret_word` was fetched but never called, and Live web-searched instead.
  The app does not use it.

## Evidence (2026-10-06, Google's web client in a browser)

1. Text: "What is on my Google Calendar tomorrow?" returned the 2 real events plus a Calendar card.
2. Live (spoken via an injected AudioContext mic): the same question got "I don't have access to
   your personal Google Calendar". Same result with v150 and extra capabilities.
3. Both: Live was stopped, a text turn in the same conversation read the Calendar, and Live was started
   again. Asked by voice "What meeting did you just find for me tomorrow?", Live answered "Meeting with Danit at 11:00". **Live sees the text
   turn's result.** It does not see card-only fields such as the location.
4. Write path: a text turn "Create a Google Calendar event titled CLAUDE TEST delete me…" showed a
   confirmation card (**Add Event** / Cancel). Clicking it created the event. "Delete…" showed
   **Remove**, clicking it deleted the event, and a follow-up listing confirmed it was gone.

## Remaining unknowns

- Reminders were not tried.
- How to confirm a write (see "Confirmation cards") with a plain request. On Google's page a click did it;
  the app's text turns have no code for it.
- The setup list `[[4,28,1,3],[4,1]]` is unmapped. A future server flag could give Live tools
  natively, so re-test Live now and then.

## Keep / Tasks / Gmail / Home, verified 2026-10-06 (Google's web client in a browser)

Read-only text turns. One write per app was triggered only to see its card, then **Cancelled** - nothing
was created or sent (re-reads confirmed).

| App       | Text path             | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --------- | --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Keep**  | **Yes**               | Read real notes (incl. a long Hebrew note). Write shows a confirmation card.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **Tasks** | **Yes**               | Read real active + completed tasks. Write shows a confirmation card.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| **Gmail** | **Read yes, send no** | Summarised real unread emails. Compose+send is refused: "I cannot send emails on your behalf." No send card is offered.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| **Home**  | **No**                | "I don't have access to your real-time smart home device registry or API status." It only infers devices from past chat memory - no live state, no device card. Unsupported on this path. Re-checked 2026-10-06 on `/app` text too: "unable to retrieve the real-time status" (a bare "is my AC on?" got a "yes" guessed from chat history). The account's web Connected Apps page (`/apps`) lists no Google Home at all, and a Glic text turn "Turn off the AC lights" hung in a tool call until stopped. So Home (and alarms/timers) no longer take the text path: Live answers them itself. Re-add them as app topics when `/apps` lists Google Home. |

### Confirmation cards

On Google's page, a write waits for a click on a card. Keep and Tasks share one card, and its buttons
carry **generic aria-labels**, not the visible verb:

- primary: `aria-label="Button that confirms actions."` · visible text **"Add"** · `data-test-id="add-confirmation-button"` · class `confirmation-button`
- cancel: `aria-label="Button that cancels actions."` · visible text "Cancel" · `cancel-confirmation-button`

Calendar's card had "Add Event" and "Remove" buttons. It was not checked again, and may be this same
shared card now. Home is unsupported, so it has no card.

App results are cards too, drawn beside the reply's words: for Keep, the words alone were only "Here are
your Google Keep notes:", and the note itself was in the card.

## Google Home: no lights control (2027-01-01)

`home.google.com` with the saved sign-in redirects to a passkey challenge, which only a person can
answer. So the app has no lights control; it was dropped on purpose.

## Google Home through Gemini: what exists (2026-10-06)

Requirement: the app stays independent (no phone), Home goes through Gemini's own tools, and nothing
impersonates Google's apps. Findings:

- **Web client is ready, server isn't.** The Glic bundle renders app-result type **30** as a Home device
  list (`action.devices.types.*` → icon map, fallback `home_iot_device`) and type **4** as camera events.
  The server never sends them to this account: `/apps` (Connected Apps) lists Workspace, YouTube, Maps
  and third-party apps but no Google Home, and Google's help says Home "isn't available in the Gemini
  web app". Expect it to appear there first; then add Home words to
  `app/src/google/detours/spoken-intent.ts`.
- **Per-request tool slot doesn't unlock it.** StreamGenerate inner slot 8 is the composer's single tool
  pick, `[[mode, null, toolName]]` (e.g. `browser_agent`). Forcing `google_home` / `smart_home` /
  `home_automation` / `google_home_tool` (modes 0 and 3) is silently ignored: live-only questions (room
  temperature, TV volume) all got "can't access". A "24°C" answer was recalled from chat memory, not read.
- **Flag `45761586`** (`generic_calendar, generic_reminders, notes_and_lists, google_home`) only feeds
  analytics VE metadata.
- **Ask Home** (Home for web's Gemini agent, `GenAiHomeAgentService/ProcessQuery` type 8) is Gemini on the
  web, but "isn't available in your home yet" - Google lists it for US/CA/UK/IE/AU/NZ (early access in
  more countries), not Israel.
- **Robin** gets Home by advertising `GOOGLE_HOME_EXTENSION_IN_LIVE(311)`, but only with tokens minted for
  Google's signed Android app - off limits. Google Home APIs (incl. Gemini features) are Android/iOS SDKs.
  The Assistant SDK is the retiring Assistant, not Gemini.
- Verified on the phone that Gemini (Robin) itself answers Home correctly ("AC is on, 24°C, cool"), so
  the account and devices are fine; only the surface is missing.

## UPDATE 2026-10-06 (evening): a sanctioned independent route exists

The "only the surface is missing / no route" conclusion above is **superseded for independent control**.
Google shipped a **Home API / Home MCP server** in 2026 that any AI agent (Claude included) can use to
control a user's Home devices - phone-free, no impersonation, no Gemini:

- Endpoint `https://home.googleapis.com/mcp` (preprod `preprod-home.sandbox.googleapis.com/mcp`), SSE,
  OAuth 2.0 scope `https://www.googleapis.com/auth/home.platform.v2`, the user's own Google Cloud project
  - Web OAuth client. Tools: `list_homes`, `list_home_resources`, `list_home_states`, `run_home_actions`,
    `list_home_history`. Early access.
- This is NOT "Home through Gemini's own tools" - it is the app calling the Home API directly, the same
  detect-intent-and-route pattern already used for Calendar/Keep/Tasks/Gmail. Home becomes a reachable
  integration backed by the Home API, not by Gemini's tool slot.
- Two gates before building: (1) needs a **Google Home Premium Advanced** subscription (a current bug also
  admits Nest Aware Plus); (2) verify the dev/test device ("Custom AC", a cloud-to-cloud virtual device)
  actually appears via `list_home_resources` - test devices in HomeGraph aren't guaranteed to be exposed.
- Re-confirmed by RE of the Google app (`com.google.android.googlequicksearchbox` 17.64): the phone path
  is `robinfrontend-pa.googleapis.com` advertising capability 311; still off-limits (signed-app token).
- Fastest proof: Claude Code is itself an MCP client - wire the Home MCP server in and toggle the device
  before writing any app code. The app does not use this route today.
