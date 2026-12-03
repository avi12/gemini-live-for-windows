import { isError } from "./zod-guard.ts";

// The Windows App SDK release the app and the pill bootstrap; package/AppxManifest.xml's
// Microsoft.WindowsAppRuntime dependency names the same one
export const WINDOWS_APP_SDK_VERSION = {
  major: 2,
  minor: 2
} as const;

const NOT_SUPPORTED_HRESULT = "0x80070032";

// Inside a package the runtime comes from the package's dependency, and the bootstrap refuses
export function isRuntimeFromPackage({ error, isPackaged }: { error: unknown; isPackaged: boolean }) {
  const isRefusedByIdentity = isError(error) && error.message.includes(NOT_SUPPORTED_HRESULT);
  return isPackaged && isRefusedByIdentity;
}
