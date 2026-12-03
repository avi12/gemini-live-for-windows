import { runPowerShell } from "./windows-commands.ts";

const TEXT_VARIABLE = "GEMINI_LIVE_CLIPBOARD_TEXT";

export async function copyTextWithPowerShell(text: string) {
  await runPowerShell({
    script: `Set-Clipboard -Value $env:${TEXT_VARIABLE}`,
    env: {
      [TEXT_VARIABLE]: text
    }
  });
}
