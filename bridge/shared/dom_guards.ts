// Type guards for the DOM classes the bridges tell apart
import { z } from "@gemini-live/protocol/zod";
import { createLazyGuard } from "@gemini-live/protocol/zod-guard";

export const isElement = createLazyGuard(() => z.instanceof(Element));
export const isAnchorElement = createLazyGuard(() => z.instanceof(HTMLAnchorElement));
