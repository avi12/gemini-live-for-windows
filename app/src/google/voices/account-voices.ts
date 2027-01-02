import { z } from "zod";

import {
  AnonymousError,
  AnonymousFailure,
  APP_ORIGIN,
  FORM_CONTENT_TYPE,
  REQUEST_TIMEOUT_MS
} from "@/anonymous/session/constants.ts";
import { requireUsable } from "@/anonymous/session/http.ts";
import { type PublicVoice, publicVoiceSchema } from "@/anonymous/voices/parse.ts";
import type { GoogleAccountSession } from "@/google/account/google-account.ts";
import { parseJson } from "@/lib/json.ts";

/** Google's name for the call behind the page's own voice picker. */
const LIST_VOICES = "ehqUIc";
const LIST_URL = `${APP_ORIGIN}/_/BardChatUi/data/batchexecute?rpcids=${LIST_VOICES}`;
const ENVELOPE = "wrb.fr";
// The language, then whether to list the voices of every language: without that, a few are left out
const EVERY_VOICE = JSON.stringify(["en-US", true]);

const rowsSchema = z.array(z.array(z.json()));
const answerSchema = z.tuple([z.array(z.array(z.json()))]).rest(z.json());

function requestBody(requestToken: string) {
  return new URLSearchParams({
    at: requestToken,
    "f.req": JSON.stringify([[[LIST_VOICES, EVERY_VOICE, null, "generic"]]])
  });
}

/** The voices in Google's answer; empty when it holds none. */
export function parseAccountVoices(body: string) {
  // The answer starts with characters that keep it from running as a script
  const rows = rowsSchema.safeParse(parseJson(body.slice(body.indexOf("["))));
  const [, , answerText] = rows.data?.find(([envelope, call]) => envelope === ENVELOPE && call === LIST_VOICES) ?? [];
  const answer = answerSchema.safeParse(typeof answerText === "string" ? parseJson(answerText) : undefined);
  const [listed] = answer.data ?? [[]];
  return listed.flatMap(([id, , label, description]) => {
    const voice = publicVoiceSchema.safeParse({
      id,
      label,
      description: description ?? ""
    });
    return voice.success ? [voice.data] : [];
  }) satisfies PublicVoice[];
}

// Without a signal it is an account that stays
type VoicesAccount = Pick<GoogleAccountSession, "fetch" | "tokens"> & Partial<Pick<GoogleAccountSession, "signal">>;

/**
 * The voices Gemini lists for a signed-in account, more than it shows a visitor. A list that comes once
 * the account has left is dropped: it would be taken for the next one's.
 */
export async function fetchAccountVoices(account: VoicesAccount) {
  const { signal = new AbortController().signal } = account;
  const { requestToken = "" } = await account.tokens.get();
  signal.throwIfAborted();
  const response = requireUsable({
    response: await account.fetch(LIST_URL, {
      method: "POST",
      redirect: "manual",
      headers: {
        origin: APP_ORIGIN,
        "x-same-domain": "1",
        "content-type": FORM_CONTENT_TYPE
      },
      body: requestBody(requestToken),
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)])
    })
  });
  const voices = parseAccountVoices(await response.text());
  signal.throwIfAborted();

  if (voices.length === 0) {
    throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, "the account's voice list was empty");
  }

  return voices;
}
