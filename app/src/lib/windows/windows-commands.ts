import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

/** Runs reg.exe with these arguments, hidden, and resolves to what it prints. */
export async function runRegExe(args: readonly string[]) {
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

/**
 * Runs a script in Windows PowerShell, hidden. Its input travels in the environment, never in the
 * command line, so no quoting can change it.
 */
export async function runPowerShell({ script, env }: { script: string; env: Readonly<Record<string, string>> }) {
  await execFileAsync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
    windowsHide: true,
    env: {
      ...process.env,
      ...env
    }
  });
}
