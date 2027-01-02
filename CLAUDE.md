# Gemini Live for Windows

## Releases

A GitHub release with changelog highlights must also include installation instructions in its notes:

1. Download the `.msix`, `GeminiLive.cer`, `Install-GeminiLive.ps1` and `Install-WindowsAppRuntime.ps1` into one folder.
2. Run `Install-GeminiLive.ps1`, and approve the UAC prompt that trusts the certificate (first install only).
3. In Settings › Bluetooth & devices › Keyboard (older Windows builds: Personalization › Text input), under **Customize Copilot key on keyboard**, choose **Open an app**, then **Gemini Live**.
4. Nothing to sign in to: Gemini Live starts with no account. Optionally, click the gear › **Account** to sign in with Google (more voices, Google apps) or use an API key.

The **Install** section of `README.md` is the source of truth: take the wording from there, and update it first if the steps change.

- Highlights are the annotated tag's message (`git tag -a`); `scripts/Write-ReleaseNotes.ps1` builds the notes from it.
- After publishing, read the release's notes and confirm both the highlights and the installation steps are there.
