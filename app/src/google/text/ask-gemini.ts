import { AnonymousError, AnonymousFailure, APP_ORIGIN, FORM_CONTENT_TYPE } from "@/anonymous/session/constants.ts";
import { requireUsable } from "@/anonymous/session/http.ts";
import type { GoogleAccountSession } from "@/google/account/google-account.ts";
import { parseTextAnswer } from "@/google/text/text-answer.ts";

const ASK_URL = `${APP_ORIGIN}/_/BardChatUi/data/assistant.lamda.BardFrontendService/StreamGenerate`;
// An answer that reads the web or an app takes its time
const ASK_TIMEOUT_MS = 60_000;
const LANGUAGE = "en";
const REQUEST_ID_STEP = 100_000;
const FIRST_REQUEST_ID = 100_000;

// [conversation, reply, candidate, ...]: a new conversation leaves all of it empty
function conversationField(conversationId: string) {
  return [conversationId, "", "", null, null, null, null, null, null, ""];
}

function requestBody({
  prompt,
  conversationId,
  requestToken
}: {
  prompt: string;
  conversationId: string;
  requestToken: string;
}) {
  const question = [[prompt, 0, null, null, null, null, 0], [LANGUAGE], conversationField(conversationId)];
  return new URLSearchParams({
    at: requestToken,
    "f.req": JSON.stringify([null, JSON.stringify(question)])
  });
}

/**
 * One typed question to Gemini as the signed-in page sends it. Google's apps and the links of a web
 * search answer here and not in Live; asked in Live's own conversation, each knows what the other said.
 */
export function createGeminiAsker(account: Pick<GoogleAccountSession, "fetch" | "tokens">) {
  let requestId = FIRST_REQUEST_ID;

  // The signal is aborted when nobody wants the question answered any more; without one, somebody always does
  return async function ask({
    prompt,
    conversationId = "",
    signal = new AbortController().signal
  }: {
    prompt: string;
    conversationId?: string | undefined;
    signal?: AbortSignal;
  }) {
    const { requestToken = "", buildLabel = "", pageSession = "" } = await account.tokens.get();
    // Reading the page takes a moment, and what is not wanted by now is never sent: it may change something
    signal.throwIfAborted();
    requestId += REQUEST_ID_STEP;
    const query = new URLSearchParams({
      bl: buildLabel,
      "f.sid": pageSession,
      hl: LANGUAGE,
      _reqid: String(requestId),
      rt: "c"
    });
    const response = requireUsable({
      response: await account.fetch(`${ASK_URL}?${query}`, {
        method: "POST",
        redirect: "manual",
        headers: {
          origin: APP_ORIGIN,
          "x-same-domain": "1",
          "content-type": FORM_CONTENT_TYPE
        },
        body: requestBody({
          prompt,
          conversationId,
          requestToken
        }),
        signal: AbortSignal.any([signal, AbortSignal.timeout(ASK_TIMEOUT_MS)])
      })
    });
    const answer = parseTextAnswer(await response.text());
    if (!answer) {
      throw new AnonymousError(AnonymousFailure.UNEXPECTED_RESPONSE, "the answer had no words");
    }

    return answer;
  };
}

export type GeminiAsker = ReturnType<typeof createGeminiAsker>;
