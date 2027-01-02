import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { AnonymousError, AnonymousFailure } from "@/anonymous/session/constants.ts";

import { createGeminiAsker } from "./ask-gemini.ts";
import { parseTextAnswer, plainText } from "./text-answer.ts";

const CONVERSATION = "c_1";
const SOURCES_INDEX = 37;

// One line of the answer as Google streams it: the words so far, and the pages it read
function answerLine({ text, pages = [] }: { text: string; pages?: [string, string, string | null][] }) {
  const candidate: unknown[] = ["rc_1", [text]];
  candidate[SOURCES_INDEX] = [null, [[null, null, null, null, null, null, null, pages]]];
  const payload = [null, [CONVERSATION, "r_1"], null, null, [candidate]];
  return JSON.stringify([["wrb.fr", null, JSON.stringify(payload)]]);
}

function bodyOf(...lines: string[]) {
  return [")]}'", "", ...lines.flatMap(line => [String(line.length), line])].join("\n");
}

describe("parseTextAnswer", () => {
  it("takes the last, whole text and the links in it", () => {
    const answer = parseTextAnswer(
      bodyOf(
        answerLine({ text: "Here" }),
        answerLine({
          text: "Here is **the** [Otter page](https://en.wikipedia.org/wiki/Otter).",
          pages: [["icon", "https://other.test/", "Only read"]]
        })
      )
    );
    assert.deepEqual(answer, {
      text: "Here is the Otter page.",
      links: [
        {
          title: "Otter page",
          uri: "https://en.wikipedia.org/wiki/Otter"
        }
      ],
      conversationId: CONVERSATION
    });
  });

  it("keeps the brackets in a link's address", () => {
    const answer = parseTextAnswer(
      bodyOf(answerLine({ text: "See [Mercury](https://en.wikipedia.org/wiki/Mercury_(planet)) now." }))
    );
    assert.equal(answer?.text, "See Mercury now.");
    assert.equal(answer.links[0]?.uri, "https://en.wikipedia.org/wiki/Mercury_(planet)");
  });

  it("gives the pages it read when it names none, each once and only those with a title", () => {
    const answer = parseTextAnswer(
      bodyOf(
        answerLine({
          text: "Sunny.",
          pages: [
            ["icon", "https://weather.test/", "Weather"],
            ["icon", "https://weather.test/", "Weather"],
            ["icon", "https://untitled.test/", null]
          ]
        })
      )
    );
    assert.deepEqual(answer?.links, [
      {
        title: "Weather",
        uri: "https://weather.test/"
      }
    ]);
  });

  it("finds no answer in a body of another shape", () => {
    assert.equal(parseTextAnswer("<html></html>"), undefined);
    assert.equal(parseTextAnswer('[["wrb.fr",null,"[]"]]'), undefined);
  });
});

describe("plainText", () => {
  it("drops what a page would have drawn and keeps the words", () => {
    assert.equal(
      plainText("http://googleusercontent.com/card_content/0\n## Today\n* *Lunch* at 2 * 3\n- `Call` __Dana__"),
      "Today\nLunch at 2 * 3\nCall Dana"
    );
  });
});

describe("createGeminiAsker", () => {
  function setup(body: string) {
    const requests: {
      url: URL;
      form: URLSearchParams;
    }[] = [];
    const ask = createGeminiAsker({
      tokens: {
        get: () =>
          Promise.resolve({
            host: "https://live.test",
            apiKey: "KEY",
            serverToken: "TOK",
            speechKey: "SPEECH",
            requestToken: "AT",
            buildLabel: "BUILD",
            pageSession: "SESSION"
          }),
        clear: () => undefined
      },
      fetch(url, init) {
        requests.push({
          url: new URL(url),
          form: init?.body instanceof URLSearchParams ? init.body : new URLSearchParams()
        });
        return Promise.resolve(new Response(body));
      }
    });
    return {
      ask,
      requests
    };
  }

  it("asks in the conversation it is given, as the signed-in page would", async () => {
    const { ask, requests } = setup(bodyOf(answerLine({ text: "Hello" })));
    const answer = await ask({
      prompt: "Hi",
      conversationId: CONVERSATION
    });
    assert.equal(answer.text, "Hello");
    const [request] = requests;
    assert.equal(request?.form.get("at"), "AT");
    assert.equal(request.url.searchParams.get("bl"), "BUILD");
    assert.match(request.form.get("f.req") ?? "", /Hi/);
    assert.match(request.form.get("f.req") ?? "", /c_1/);
  });

  it("fails in words the app knows when the answer has none", async () => {
    await assert.rejects(
      setup("").ask({ prompt: "Hi" }),
      error => error instanceof AnonymousError && error.failure === AnonymousFailure.UNEXPECTED_RESPONSE
    );
  });
});
