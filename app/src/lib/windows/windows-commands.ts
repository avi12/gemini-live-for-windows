import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Runs reg.exe with these arguments, hidden, and resolves to what it prints. */
async function runRegExe(args: readonly string[]) {
  const { stdout } = await execFileAsync("reg.exe", args, { windowsHide: true });
  return stdout;
}

/** What `reg query` prints for these arguments; empty when the key or value is missing. */
export async function queryRegistry(args: readonly string[]) {
  try {
    return await runRegExe(["query", ...args]);
  } catch {
    return "";
  }
}

// PowerShell takes a second to start, and a few on a busy PC. One that hangs is ended, as the next may be
// waiting for it: copies are made one at a time
const POWERSHELL_LIMIT_MS = 15_000;

/**
 * Runs a script in Windows PowerShell, hidden. Its input travels in the environment, never in the
 * command line, so no quoting can change it. Rejects when the script fails or takes too long.
 */
export async function runPowerShell({
  script,
  env,
  limitMs = POWERSHELL_LIMIT_MS
}: {
  script: string;
  env: Readonly<Record<string, string>>;
  limitMs?: number;
}) {
  await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true,
    timeout: limitMs,
    env: {
      ...process.env,
      ...env
    }
  });
}
