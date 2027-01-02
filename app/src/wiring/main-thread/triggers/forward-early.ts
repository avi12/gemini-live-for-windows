import { forwardTrigger } from "@/core/instance/instance.ts";
import { userArguments } from "@/entry/activation/activation.ts";
import { readActivation } from "@/entry/activation/packaged-activation.ts";
import { pressOf } from "@/wiring/main-thread/triggers/first-trigger.ts";

/**
 * Hands this start to the app already running, before this copy loads the app's code: the press it was
 * made for, or that nobody pressed anything. Each key press starts a copy of the app; one that loaded the
 * whole main thread first (from the dev run, seconds) only to learn the app was running made every press
 * seconds late. With no app there, the copy goes on to start, and startApp's claim settles a race between
 * two first launches.
 *
 * @param options - The process arguments and how Windows says it started the process, for tests.
 * @returns Whether an app is running, which has the press now.
 */
export async function forwardToRunningApp({
  argv = process.argv,
  ...reading
}: {
  argv?: readonly string[];
  readKind?: () => Promise<number | undefined>;
} = {}) {
  const activation = await readActivation({
    args: userArguments(argv),
    ...reading
  });
  return forwardTrigger({ trigger: pressOf(activation) });
}
