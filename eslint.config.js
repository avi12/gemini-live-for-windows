import { svelte } from "lint-config/eslint/svelte";

// Svelte reloads a changed `.svelte.ts` module whole on a dev hot swap, so its module-level `let`s,
// `$state`s and what it makes with `new` (a SvelteMap) all start over: a window that lost its link to
// the host, its measured parts or its fold reads empty and hides the pill until the app restarts. Such
// state belongs in `keptAcrossSwaps` (pill/src/lib/kept-across-swaps.ts). Plain `.ts` modules are
// swapped by winui-svelte's transform, which keeps their state.
const SWAP_LOSES_IT =
  "A dev hot swap resets module-level state, which can hide the pill: keep it in keptAcrossSwaps (pill/src/lib/kept-across-swaps.ts)";

const MODULE_STATE_SELECTORS = [
  "Program > VariableDeclaration[kind='let']",
  "Program > ExportNamedDeclaration > VariableDeclaration[kind='let']",
  "Program > VariableDeclaration > VariableDeclarator > CallExpression.init[callee.name=/^\\$state/]",
  "Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > CallExpression.init[callee.name=/^\\$state/]",
  "Program > VariableDeclaration > VariableDeclarator > NewExpression.init",
  "Program > ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > NewExpression.init"
];

const swapSafeRuneModules = {
  files: ["pill/src/**/*.svelte.ts"],
  rules: {
    "no-restricted-syntax": [
      "error",
      ...MODULE_STATE_SELECTORS.map(selector => ({
        selector,
        message: SWAP_LOSES_IT
      }))
    ]
  }
};

export default [
  ...svelte({ ignores: [".fallow/", "pill/dist/", "app/dist/", "bridge/dist/", ".claude/worktrees/"] }),
  swapSafeRuneModules
];
