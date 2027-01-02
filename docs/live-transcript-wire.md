# Live transcript from the wire

The app talks to Google's Live service itself (`app/src/anonymous/session/`), with or without an
account, and takes the words of both speakers from the messages below. Each message says who spoke, so
the two are never mixed up. The captions on Google's own page sometimes are: they label Gemini's
speech "You:", typically the filler before a tool call ("Let me check on that for you.").

The message layout was first captured on 2026-10-06 from Google's web client. The sign-in, the
conversation id and the typed turns were proven on 2027-01-01 with plain HTTPS requests and no page.

## Transport

- Live = Closure WebChannel to `https://geminiweb-pa.clients6.google.com/v1/processSession`.
- POSTs carry the uplink; long-poll **GETs** are the downlink.
- Node 26's `fetch` uses HTTP/2, and its session breaks after about 1000 to 1700 uplink POSTs
  (`ERR_HTTP2_TOO_MANY_INVALID_FRAMES`); the app reconnects. The Node 24 that ships with the app uses
  HTTP/1.1.

## Signing in (2027-01-01)

- Live takes the sign-in as the usual cookie header plus extra lines in the `$httpHeaders` parameter:
  `Authorization`, with the `SAPISIDHASH`, `SAPISID1PHASH` and `SAPISID3PHASH` proofs, and
  `X-Goog-AuthUser:0`. The code is in `app/src/google/account/`.
- Signed in, the server does not drop the connection after each turn (no error 1100, see below), and the
  conversation is remembered.
- The page's script names the same 10 voices as the signed-out one, but the account's own list has 13: call
  `ehqUIc` of `/_/BardChatUi/data/batchexecute` with `["en-US",true]` and the page's token (`SNlM0e`) as `at`. It
  adds Flare (`E20`), Glow (`E5`) and Polaris (`E22`), with no description. The Listen service speaks all three. The
  code is in `app/src/google/voices/`.

## Going on with a conversation (signed in, 2027-01-01)

- After a turn, the downlink names the conversation it was saved in at `MSG[6][0][2][0][0]` (`c_...`).
- Setup field `[7][0]` = `[<that id>]` goes on with it. A plain string, or a list with more ids, is refused
  with status 3.

## Typed turns in the same conversation (2027-01-01)

- `POST https://gemini.google.com/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate`
  (code: `app/src/google/text/ask-gemini.ts` and `text-answer.ts`).
- Asked in Live's conversation, each side knows what the other said.
- Asked while a spoken turn is still going on, it does not answer until it times out (60 s). So the app
  waits for Gemini to finish talking.

## Downlink framing

Body = repeated `<length>\n<chunk>`, length in UTF-16 units (Closure's `ChannelRequest`). Each
chunk is JSON: `[[arrayId, payload], ...]`.

- `payload = ["noop"]` - keepalive.
- `payload = [[null, MSG], ...]` - server message(s). `MSG[0]` is a string sequence number.
- `payload = [[null,null,null,null,null,[[["<seq>",n],...]]]]` - input acks (ignored).

Inside `MSG`:

| Field       | Meaning                                                                                                                      | Example                                                                                |
| ----------- | ---------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `MSG[7]`    | **Input transcription** (user), cumulative. `[[text]]` partial, `[null,[text]]` final                                        | `["10",null,…,null,[null,["Can you check what is on my calendar for tomorrow?"]]]`     |
| `MSG[1][5]` | **Output transcription** (Gemini), one fragment: `[text, start, end, first]`; `first` = 1 on a generation's opening fragment | `["22",[null,null,null,null,null,["Let me take a moment to ",[],[null,960625000],1]]]` |
| `MSG[1][0]` | Audio config `[3, 24000, 1, "<generation>"]` (generation id increments)                                                      | `["17",[[3,24000,1,"1"]]]`                                                             |
| `MSG[1][1]` | Audio chunk `[<base64 mp3>]`                                                                                                 |                                                                                        |
| `MSG[1][2]` | Generation complete (`[null,null,[]]`)                                                                                       | `["71",[null,null,[]]]`                                                                |
| `MSG[1][3]` | Interrupted / barge-in (`[null,null,null,[]]`)                                                                               |                                                                                        |
| `MSG[1][4]` | Audio stream markers (`"1-audio-stream"`, `"<uuid>-wait-for-audio"`)                                                         |                                                                                        |
| `MSG[3]`    | Status / tool events, e.g. `[[[30,null,null,["<uuid>",null,"google_search:search"]]]]`                                       |                                                                                        |
| `MSG[6]`    | Conversation metadata; later repeats the user prompt and the full reply text                                                 |                                                                                        |

## How the messages group into utterances

- **User**: `MSG[7]` replaces the open user utterance's text (opening one if none); a final
  (`[null,[text]]`) closes it.
- **Gemini**: `MSG[1][5]` appends to the open assistant utterance; a new one opens when none is
  open or the fragment has `first` = 1. `MSG[1][2]` (complete) or `MSG[1][3]` (interrupted)
  closes it. A tool-call filler and the answer that follows are separate generations, so they
  arrive as two Gemini utterances.
- Gemini starting a generation closes any still-open user utterance; a late final for it updates
  that utterance instead of opening a new one.

## Observed sequence (tool call with filler)

```
MSG[7]     [[" Search the web for today's weather in Tel Aviv."]]      partial
MSG[7]     [null,["Search the web for today's weather in Tel Aviv."]]  final
MSG[1][0]  [3,24000,1,"2"]                                              generation 2 audio
MSG[1][5]  ["Let me quickly check ",[],[null,880625000],1]               first fragment
MSG[3]     [[[30,null,null,["<uuid>",null,"google_search:search"]]]]    async search
MSG[1][5]  [" for you.",…,0]
MSG[1][2]  [null,null,[]]                                               complete
MSG[1][0]  [3,24000,1,"3"]                                              answer = new generation
MSG[1][5]  ["The current weather in ",[],[null,800625000],1]
```

## Voice (checked signed out, 2027-01-01)

- The setup message has no voice field: the page's builder sets only the locale, the capabilities, the
  time zone and the conversation. Picking a voice there writes two account preferences (61 name, 62
  language) and restarts Live, so a signed-out session always speaks in the default voice.
- The text runs ahead of the sound: about 37 s of speech, with its text, arrived in 5 s. `start` and `end` of
  `MSG[1][5]` are `["<seconds>", nanos]` into that generation's audio, and leave out a zero.
- So a chosen voice says that text through the service behind the page's Listen button
  (`speechs3proto2-pa.googleapis.com`, key `VVlN6d` of the public page, no account). First sound in about 0.3 s.

## The server drops the connection after a turn (signed out, 2027-01-01)

- Once a turn is over, the server repeats it in `MSG[6]` to save it, and then ends the connection with status 13,
  `BardErrorInfo` 1100 (`CONTRIBUTION_SERVICE_INTERNAL`). Every run did this. With playback reports held back the
  turn never ends, but then the next question gets no answer.
- Setup fields that did not help: the turn id (`[7][3]`), a mode id, client capabilities, and a temporary chat
  (field 46 of the chat request in `[7][4][0]`).
- So the session opens the next connection itself (about 0.2 s) and keeps the mic while it does. The new one knows
  nothing of the turns before: neither the conversation id (`[7][0]`) nor text in `[7][4][0]` brought them back.
  With an account, neither happens (see "Signing in").
- A lookup spans two replies: the first only says so, with `MSG[3]` `[[[30,…,["<uuid>",null,"google_search:search"]]]]`,
  and the second answers once the first was reported as played. Left alone, the turn is saved after the second.
- Any sound that cuts in between the two ("Okay, thanks.") has the turn saved at once, so the connection drops and
  the answer never comes. The app then asks the next connection again with the sound of the question
  (`app/src/anonymous/session/question/`). It goes up as one utterance: with the pause left in, the server took the
  second part for another interruption and dropped the connection again.

## Caveats

- Text is the server's own transcription, so it can differ slightly from what was said
  (e.g. a clipped first word).
- The index layout is reverse-engineered, and Google can change it without notice. The app skips a shape
  it does not know, and there is no other source of captions.
