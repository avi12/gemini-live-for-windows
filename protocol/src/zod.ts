import { z } from "zod";

// Node (the app, the pill's UI thread, the workers) has no CSP, so zod compiles its object schemas
// there. The page bridges run under Google's Trusted-Types CSP, and extension pages under their own:
// zod's `new Function` probe would be blocked there, and Google's page would report the violation,
// so they skip the probe and run jitless.
// package.json lists this file under sideEffects: without that, bundlers drop this call
const IS_NODE = "process" in globalThis;
z.config({ jitless: !IS_NODE });

export { z };
