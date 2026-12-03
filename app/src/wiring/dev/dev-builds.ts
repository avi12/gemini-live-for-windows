import path from "node:path";

import type { PillDevMarker } from "@gemini-live/protocol/pill-dev";

import type { ShippedFiles } from "@/wiring/main-thread/shipped-files.ts";

// Where `bun run dev` keeps the page bridges and the extension built from the repo: bridge/build.mjs
// --watch and the extension's `wxt build` (pill/dev/attach/dev-builds.ts) write here
const BRIDGES_BUILD = path.join("bridge", "dist");
const EXTENSION_BUILD = path.join("extension", ".output", "chrome-mv3");

export function devBuildFolders(repoRoot: string) {
  return {
    bridgesDirectory: path.join(repoRoot, BRIDGES_BUILD),
    extensionDirectory: path.join(repoRoot, EXTENSION_BUILD)
  };
}

// While `bun run dev` runs, the bridges and the extension come from the repo's builds, like the
// threads' code does (source-loader.ts); otherwise the ones shipped beside the app
export function withDevBuilds({
  files,
  marker
}: {
  files: ShippedFiles;
  marker: Pick<PillDevMarker, "repoRoot"> | undefined;
}) {
  if (!marker) {
    return files;
  }

  return {
    ...files,
    ...devBuildFolders(marker.repoRoot)
  };
}
