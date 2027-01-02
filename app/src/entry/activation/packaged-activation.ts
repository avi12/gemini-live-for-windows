import { readInstalledVersion } from "@/core/updates/version/installed-version.ts";
import { ActivationKind, describeActivation } from "@/entry/activation/activation.ts";

// How Windows started this packaged process (`ExtendedActivationKind` of the Windows App SDK, from
// `AppInstance.GetActivatedEventArgs`), for `describeActivation`. Undefined when the answer cannot be had,
// as in an unpackaged run. Both modules load only here: a press of the key, which says what it is by its
// argument, must not wait for them.
async function readPackagedKind() {
  const isUnpackaged = (await readInstalledVersion()) === undefined;
  if (isUnpackaged) {
    return undefined;
  }

  try {
    const { roInitialize } = await import("@microsoft/dynwinrt");
    roInitialize();
    const lifecycle = await import("winui-svelte/bindings/microsoft/windows/app-lifecycle/AppInstance");
    return lifecycle.AppInstance.getCurrent().getActivatedEventArgs().kind;
  } catch {
    return undefined;
  }
}

/**
 * How this process was started. A start with no argument that says so is either a person's or the sign-in
 * task's, and only Windows can tell the two apart, so it is asked then.
 */
export async function readActivation({
  args,
  readKind = readPackagedKind
}: {
  args: readonly string[];
  readKind?: () => Promise<number | undefined>;
}) {
  const activation = describeActivation({ args });
  const isToldByArgument = activation.kind !== ActivationKind.LAUNCH;
  if (isToldByArgument) {
    return activation;
  }

  return describeActivation({
    args,
    packagedKind: await readKind()
  });
}
