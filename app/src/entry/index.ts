/**
 * The process entry layer: how the process starts, how it hears the Copilot key, and how it becomes
 * `GeminiLive.exe` (`scripts\install.ps1`, `package\AppxManifest.xml`).
 *
 * Wiring for the app (main.ts / window.ts, owned by the composition):
 * - main thread, first line: `ensureDpiAware()`. Then `readActivation({ args: userArguments(process.argv) })`,
 *   which asks the Windows App SDK (`AppInstance.getCurrent().getActivatedEventArgs().kind`) only for a start
 *   with no argument. A `key` activation is a Copilot key press with `KeySource.COLD_START`; one a second
 *   copy hands over through the single-instance pipe is `KeySource.FORWARDED`. A `startup` or `recovered`
 *   activation is no press: it starts no conversation, nor does it end one in an app already running.
 * - UI worker: `startFastPath({ onTrigger })`, sending each press with `createKeyTriggerSender` over its own
 *   MessageChannel; the main thread serves it with `serveKeyTriggers`.
 * - For the spike, the UI worker calls `startFastPathSpike()` instead when `isFastPathSpikeRequested()`.
 *
 * WHAT ONLY A REAL PACKAGED RUN CAN VERIFY (run `scripts\Register-FastPathSpike.ps1`, a throwaway package
 * `Avi.GeminiLiveFastPathSpike` that leaves the installed app alone; read
 * `%USERPROFILE%\.gemini-live\fast-path-spike.log`):
 *
 * 1. Posted or sent. Select "Gemini Live SPIKE" in Settings > Personalization > Text input > Copilot key.
 *    The log must show the self-test line (`id=0x8001 wParam=99`: the hook works), then press Win+C
 *    (tap), hold and release. `id=0x8001 wParam=0/1/2` lines = POSTED: ship the TypeScript path as is.
 *    No line after the self-test = SENT, or the shell ignores the hidden window. Then try a
 *    WS_EX_TOOLWINDOW window shown off screen before concluding. Only if still silent, build the shim:
 *    a DLL of about 25 lines of C exporting `InstallFastPath(HWND hwnd, UINT wmCopilot, UINT wmRepost)`.
 *    It calls `SetWindowSubclass(hwnd, proc, 1, wmRepost)`; `proc` does
 *    `if (msg == wmCopilot) { PostMessageW(hwnd, wmRepost, wParam, 0); return 0; }`, removes itself on
 *    `WM_NCDESTROY`, and otherwise returns `DefSubclassProc`. Node loads it with `bindFunction({ library:
 *    <absolute path> })` on the UI worker (the window's thread) and the hook listens for `wmRepost`
 *    (WM_APP+2). NOT built, because nothing proves it is needed.
 * 2. The property read-back. Unpackaged it reads back as text (type 31, VT_LPWSTR) converting to 32769 =
 *    0x8001, so the type-31 reading was the window property store keeping values as text and is not a bug.
 *    The spike's first line prints `property=32769`; confirm the same packaged.
 * 3. `uap3:Protocol Parameters="%1"`: launch `geminilive-key://?state=HoldStart` (Win+R) with the app NOT
 *    running; the log of the normal app (or `describeActivation`) must see it at `process.argv[2]`, quotes
 *    stripped. Also confirm a Win+C press with the app closed starts it with that argument.
 * 4. Startup task: sign out and in; `packagedKind` must be 1020 (StartupTask) and no conversation starts. Again,
 *    pressing the key before the task runs: its copy must leave the conversation alone (the log shows no
 *    `key: Tap from forwarded` but the person's own).
 * 5. GUI subsystem: Start menu, protocol and alias launches show no console window and `process.stdin`
 *    still works.
 * 6. Packaged identity: `PILL_IS_PACKAGED` is not set by anyone now; the app must use the package-identity
 *    check, and the Windows App SDK bootstrap must be skipped (it fails 0x80070032 in a package).
 * 7. DPI: per-monitor DPI v2 holds in the packaged exe (node.exe's own manifest is console-era; the call at
 *    startup is the net). Embedding an `RT_MANIFEST` with `PerMonitorV2` would need a resource editor
 *    after postject; not done.
 * 8. Authenticode: postject breaks node.exe's signature; the MSIX is signed as a whole. Confirm Smart App
 *    Control and Defender accept the installed exe, and note the first cold start (874 ms measured
 *    unpackaged on the first run, 74 to 80 ms after).
 * 9. Win2D classes ("Class not registered" in the installed log) need `inProcessServer` entries in the
 *     manifest; the SEA manifest does not add them.
 */
export {};
