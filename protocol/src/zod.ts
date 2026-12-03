import { z } from "zod";

// The page bridges run under Google's Trusted-Types CSP, and extension pages under their own: both
// block the `new Function` probe zod runs on its first object-schema build
z.config({ jitless: true });

export { z };
