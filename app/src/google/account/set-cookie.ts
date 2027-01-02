import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { isAuthCookie } from "@/google/session/cookies.ts";

const MS_PER_SECOND = 1000;

function splitPair(pair: string) {
  const [name = "", ...value] = pair.split("=");
  return {
    name: name.trim(),
    value: value.join("=").trim()
  };
}

function expiryOf({ attributes, nowMs }: { attributes: Map<string, string>; nowMs: number }) {
  const maxAge = attributes.get("max-age");
  if (maxAge !== undefined) {
    return nowMs / MS_PER_SECOND + Number(maxAge);
  }

  const expires = Date.parse(attributes.get("expires") ?? "");
  return Number.isNaN(expires) ? null : expires / MS_PER_SECOND;
}

// One Set-Cookie line as the cookie it makes; undefined for one that is no part of the sign-in
function parseSetCookie({ line, host, nowMs }: { line: string; host: string; nowMs: number }) {
  const [pair = "", ...rest] = line.split(";");
  const { name, value } = splitPair(pair);
  if (!isAuthCookie(name)) {
    return undefined;
  }

  const attributes = new Map(
    rest.map(splitPair).map(attribute => [attribute.name.toLowerCase(), attribute.value] as const)
  );
  const domain = attributes.get("domain")?.replace(/^\./, "");
  const cookie: BrowserCookie = {
    name,
    value,
    domain: domain ? `.${domain}` : host,
    path: attributes.get("path") || "/",
    secure: attributes.has("secure"),
    httpOnly: attributes.has("httponly"),
    sameSite: attributes.get("samesite")?.toLowerCase() ?? null,
    expirationDate: expiryOf({
      attributes,
      nowMs
    })
  };
  return cookie;
}

/** The parts of the sign-in that an answer sets anew, by name alone: the log must not hold the values. */
export function namesSetBy(lines: readonly string[]) {
  return lines.map(line => splitPair(line).name).filter(isAuthCookie);
}

/** Whether a browser would send this cookie to this address now. */
export function isSentTo({ cookie, url, nowMs }: { cookie: BrowserCookie; url: URL; nowMs: number }) {
  const isForSubdomains = cookie.domain.startsWith(".");
  const isHostMatch = isForSubdomains ? `.${url.hostname}`.endsWith(cookie.domain) : url.hostname === cookie.domain;
  const isPathMatch = url.pathname.startsWith(cookie.path);
  const hasExpired = typeof cookie.expirationDate === "number" && cookie.expirationDate * MS_PER_SECOND <= nowMs;
  return isHostMatch && isPathMatch && !hasExpired;
}

/** The cookies after an answer set some of them anew. */
export function withSetCookies({
  cookies,
  lines,
  host,
  nowMs
}: {
  cookies: readonly BrowserCookie[];
  lines: readonly string[];
  host: string;
  nowMs: number;
}) {
  function keyOf({ domain, path, name }: BrowserCookie) {
    return `${domain}|${path}|${name}`;
  }

  const byKey = new Map(cookies.map(cookie => [keyOf(cookie), cookie] as const));
  for (const line of lines) {
    const cookie = parseSetCookie({
      line,
      host,
      nowMs
    });
    if (cookie) {
      byKey.set(keyOf(cookie), cookie);
    }
  }

  return [...byKey.values()];
}
