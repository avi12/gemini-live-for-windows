import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Bundles the TypeScript page bridges to the plain JS the app embeds and injects at document-start.
// Each bridge is one self-contained IIFE: its modules and the messaging package are bundled in. Run
// via `bun run build` (type-checks first) or directly with `node build.mjs`. With `--watch` (what
// `bun run dev` runs) it rebuilds a bridge whenever one of its files is saved, and the app swaps
// the new bundle into its live page.
import { context } from "esbuild";

const here = dirname(fileURLToPath(import.meta.url));
const outDir = resolve(here, "dist");
const IS_WATCHING = process.argv.includes("--watch");

// Each bridge's entry file lives in the folder named for the page it runs in.
const bridges = [
  {
    folder: "glic",
    name: "glic_bridge"
  },
  {
    folder: "home",
    name: "home_bridge"
  }
];

/** Logs each finished build, so the watcher's output says when a bridge was rebuilt. */
function reportBuilds(name) {
  return {
    name: "report",
    setup(build) {
      build.onEnd(result => {
        const isClean = result.errors.length === 0;
        console.log(isClean ? `bundled ${name}.js` : `${name}.js failed: ${result.errors.length} error(s)`);
      });
    }
  };
}

for (const { folder, name } of bridges) {
  const bridgeContext = await context({
    entryPoints: [resolve(here, folder, `${name}.ts`)],
    outfile: resolve(outDir, `${name}.js`),
    bundle: true,
    format: "iife",
    // Zod, which every bridge carries, is several times its minified size otherwise
    minify: true,
    target: "es2022",
    platform: "browser",
    legalComments: "none",
    logLevel: IS_WATCHING ? "error" : "warning",
    plugins: [reportBuilds(name)],
    banner: {
      js: `// GENERATED from bridge/${folder}/${name}.ts - edit the TypeScript, then \`bun run --cwd bridge build\`.`
    }
  });
  if (IS_WATCHING) {
    await bridgeContext.watch();
    continue;
  }

  const result = await bridgeContext.rebuild();
  await bridgeContext.dispose();

  if (result.errors.length > 0) {
    process.exitCode = 1;
  }
}
