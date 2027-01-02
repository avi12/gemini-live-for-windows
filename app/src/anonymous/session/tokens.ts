import { AnonymousError, AnonymousFailure, PageValue, TOKEN_TTL_MS } from "@/anonymous/session/constants.ts";
import { requireUsable } from "@/anonymous/session/http.ts";
import { type PageReader, readPageOverHttps } from "@/anonymous/session/page-reader.ts";
import { toError } from "@/lib/error-message.ts";
import { createInFlight } from "@/lib/state/in-flight.ts";

export interface PageTokens {
  readonly host: string;
  readonly apiKey: string;
  readonly serverToken: string;
  // Only the choice of voice needs it, so Live starts without it
  readonly speechKey: string | undefined;
  // On a signed-in page only: what the account's own requests are made with
  readonly requestToken: string | undefined;
  readonly buildLabel: string | undefined;
  readonly pageSession: string | undefined;
}

export interface TokenProviderDeps {
  readonly readPage: PageReader;
  readonly now: () => number;
}

function readValue({ html, name }: { html: string; name: string }) {
  const found = new RegExp(`"${name}":"([^"]*)"`).exec(html)?.[1];
  if (!found) {
    throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, `page has no ${name}`);
  }

  try {
    const value: unknown = JSON.parse(`"${found}"`);
    if (typeof value === "string") {
      return value;
    }
  } catch {
    // Falls through to the same failure as a value that is not a string
  }

  throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, `page ${name} is not readable`);
}

function readOptionalValue(given: { html: string; name: string }) {
  try {
    return readValue(given);
  } catch {
    return undefined;
  }
}

async function downloadTokens({ readPage }: TokenProviderDeps) {
  let response: Response;
  try {
    response = await readPage();
  } catch (error) {
    // Reading it can fail for a reason already known, such as no sign-in to read it with
    throw error instanceof AnonymousError
      ? error
      : new AnonymousError(AnonymousFailure.UNREACHABLE, toError(error).message);
  }

  const html = await requireUsable({ response }).text();
  return {
    host: readValue({
      html,
      name: PageValue.HOST
    }),
    apiKey: readValue({
      html,
      name: PageValue.API_KEY
    }),
    serverToken: readValue({
      html,
      name: PageValue.SERVER_TOKEN
    }),
    speechKey: readOptionalValue({
      html,
      name: PageValue.SPEECH_KEY
    }),
    requestToken: readOptionalValue({
      html,
      name: PageValue.REQUEST_TOKEN
    }),
    buildLabel: readOptionalValue({
      html,
      name: PageValue.BUILD_LABEL
    }),
    pageSession: readOptionalValue({
      html,
      name: PageValue.PAGE_SESSION
    })
  } satisfies PageTokens;
}

interface TokenCache {
  kept?: {
    readonly tokens: PageTokens;
    readonly fetchedAt: number;
  };
}

/**
 * The page values every session needs, read once and reused for 10 minutes: asking /app for
 * each session got an address sent to Google's robot check. A failure is never cached and never
 * retried here; concurrent callers share the one request in flight.
 */
export function createTokenProvider(deps: TokenProviderDeps) {
  // `clear` puts an empty one in its place, and a read fills the one it was started for: what a read
  // that was overtaken brings still answers whoever waited for it, and is kept nowhere
  let cache: TokenCache = {};
  const reading = createInFlight(async () => {
    const mine = cache;
    const tokens = await downloadTokens(deps);
    mine.kept = {
      tokens,
      fetchedAt: deps.now()
    };
    return tokens;
  });

  return {
    async get() {
      const { kept } = cache;
      const isFresh = kept !== undefined && deps.now() - kept.fetchedAt < TOKEN_TTL_MS;
      return isFresh ? kept.tokens : reading.ask();
    },
    clear() {
      cache = {};
      reading.forget();
    }
  };
}

export interface TokenProvider {
  get(): Promise<PageTokens>;
  clear(): void;
}

// Shared by every session of the process
export const sharedTokens = createTokenProvider({
  readPage: () => readPageOverHttps(),
  now: Date.now
});
