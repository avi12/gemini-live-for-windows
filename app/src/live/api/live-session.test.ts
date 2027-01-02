import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isError } from "@gemini-live/protocol/zod-guard";

import { LiveStatus } from "@/contracts/live-engine.ts";
import { SYSTEM_PROMPT } from "@/live/api/constants.ts";
import { createLiveSession } from "@/live/api/live-session.ts";
import {
  createFakeNetwork,
  flush,
  FRAME_BASE64,
  FRAME_BYTES,
  PCM_BASE64,
  PCM_BYTES,
  setupOf,
  TEST_KEY
} from "@/live/fakes.ts";

const ANSWER_PIECE = {
  serverContent: {
    modelTurn: {
      parts: [
        {
          inlineData: {
            mimeType: "audio/pcm;rate=24000",
            data: PCM_BASE64
          }
        }
      ]
    }
  }
};

function setup(network = createFakeNetwork()) {
  const events: string[] = [];
  const logs: string[] = [];
  const audio: Uint8Array[] = [];
  const session = createLiveSession({
    config: {
      apiKey: () => TEST_KEY,
      model: "gemini-live-test",
      voice: "Kore"
    },
    connect: network.connect,
    log(message) {
      logs.push(message);
    },
    listeners: {
      onAudio(pcm16) {
        audio.push(pcm16);
      },
      onInterrupted() {
        events.push("interrupted");
      },
      onUserText(text) {
        events.push(`user:${text}`);
      },
      onModelText(text) {
        events.push(`model:${text}`);
      },
      onAnswerOver() {
        events.push("answerOver");
      },
      onStatus(status) {
        events.push(`status:${status}`);
      },
      onClosed(reason) {
        events.push(`closed:${reason}`);
      }
    }
  });
  return {
    session,
    network,
    events,
    logs,
    audio
  };
}

async function opened(network = createFakeNetwork()) {
  const fixture = setup(network);
  await fixture.session.open();
  const first = fixture.network.sockets[0];
  assert.ok(first);
  return {
    ...fixture,
    first
  };
}

// The next socket is open and has sent its setup, which the server has not answered yet
async function reconnecting() {
  const fixture = await opened();
  fixture.network.leaveUnanswered();
  fixture.first.serverSend({
    goAway: {}
  });
  await flush();
  const second = fixture.network.sockets[1];
  assert.ok(second);
  assert.equal(second.sent.length, 1);
  return {
    ...fixture,
    second
  };
}

describe("live session setup", () => {
  it("sends the setup message with the model, voice, tools and resumption", async () => {
    const { first } = await opened();
    const [setupMessage] = first.sent;
    assert.deepEqual(setupMessage, {
      setup: {
        model: "models/gemini-live-test",
        generationConfig: {
          responseModalities: ["AUDIO"],
          mediaResolution: "MEDIA_RESOLUTION_MEDIUM",
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: {
                voiceName: "Kore"
              }
            }
          }
        },
        systemInstruction: {
          parts: [{ text: SYSTEM_PROMPT }]
        },
        tools: [
          {
            googleSearch: {}
          }
        ],
        inputAudioTranscription: {},
        outputAudioTranscription: {},
        contextWindowCompression: {
          slidingWindow: {}
        },
        sessionResumption: {}
      }
    });
  });

  it("puts the key in the url", async () => {
    const { network } = await opened();
    assert.ok(network.urls[0]?.endsWith(`?key=${TEST_KEY}`));
  });

  it("rejects when the server closes during setup, with its reason", async () => {
    const network = createFakeNetwork({ isSetupAnswered: false });
    const { session } = setup(network);
    const pending = session.open();
    await flush();
    network.sockets[0]?.serverClose({
      code: 1007,
      reason: "API key not valid"
    });
    await assert.rejects(pending, /Setup rejected: API key not valid/);
  });

  it("rejects when the first answer is not setupComplete", async () => {
    const network = createFakeNetwork({ isSetupAnswered: false });
    const { session } = setup(network);
    const pending = session.open();
    await flush();
    network.sockets[0]?.serverSendRaw('{"goAway":{}}');
    await assert.rejects(pending, /Setup rejected: /);
  });

  it("rejects without leaking the key when the socket cannot be created", async () => {
    const network = createFakeNetwork();
    network.failConnect();
    const { session } = setup(network);
    await assert.rejects(session.open(), error => isError(error) && !error.message.includes(TEST_KEY));
  });
});

describe("live session upstream", () => {
  it("sends mic audio and frames as base64 realtime input", async () => {
    const { session, first } = await opened();
    session.sendAudio(PCM_BYTES);
    session.sendFrame(FRAME_BYTES);
    assert.deepEqual(first.sent.slice(1), [
      {
        realtimeInput: {
          audio: {
            mimeType: "audio/pcm;rate=16000",
            data: PCM_BASE64
          }
        }
      },
      {
        realtimeInput: {
          video: {
            mimeType: "image/jpeg",
            data: FRAME_BASE64
          }
        }
      }
    ]);
  });
});

describe("live session downstream", () => {
  it("plays audio, interrupts and forwards transcripts", async () => {
    const { first, events, audio } = await opened();
    first.serverSend({
      serverContent: {
        interrupted: true,
        modelTurn: {
          parts: [
            {
              inlineData: {
                mimeType: "audio/pcm;rate=24000",
                data: PCM_BASE64
              }
            }
          ]
        },
        inputTranscription: {
          text: "hi"
        },
        outputTranscription: {
          text: "hello"
        }
      }
    });
    assert.deepEqual(events, ["interrupted", "user:hi", "model:hello"]);
    assert.deepEqual(audio, [PCM_BYTES]);
  });

  it("ignores empty transcriptions", async () => {
    const { first, events } = await opened();
    first.serverSend({
      serverContent: {
        inputTranscription: {},
        outputTranscription: {
          text: ""
        }
      }
    });
    assert.deepEqual(events, []);
  });

  it("logs each unhandled field once", async () => {
    const { first, logs } = await opened();
    first.serverSend({
      usageMetadata: {}
    });
    first.serverSend({
      usageMetadata: {}
    });
    assert.deepEqual(logs, ['live api: ignoring "usageMetadata"']);
  });

  it("closes with the server's reason, or a default", async () => {
    const withReason = await opened();
    withReason.first.serverClose({
      code: 1011,
      reason: "Quota exceeded"
    });
    assert.deepEqual(withReason.events, ["closed:Quota exceeded"]);
    const withoutReason = await opened();
    withoutReason.first.serverClose({
      code: 1006,
      reason: ""
    });
    assert.deepEqual(withoutReason.events, ["closed:Session ended"]);
  });

  it("ends the session on a message it cannot read", async () => {
    const { first, events } = await opened();
    first.serverSendRaw("not json");
    assert.equal(events.length, 1);
    assert.match(events[0] ?? "", /^closed:/);
  });
});

describe("live session reconnect", () => {
  it("resumes into the same conversation after goAway", async () => {
    const { session, network, first, events } = await opened();
    first.serverSend({
      sessionResumptionUpdate: {
        resumable: true,
        newHandle: "handle-1"
      }
    });
    first.serverSend({
      goAway: {
        timeLeft: "10s"
      }
    });
    await flush();
    const second = network.sockets[1];
    assert.ok(second);
    assert.deepEqual(events, [`status:${LiveStatus.RECONNECTING}`, `status:${LiveStatus.LISTENING}`]);
    assert.equal(first.closes.length, 1);
    assert.deepEqual(setupOf(second.sent[0])?.sessionResumption, { handle: "handle-1" });
    session.sendAudio(new Uint8Array([1]));
    assert.equal(second.sent.length, 2);
    assert.equal(first.sent.length, 1);
  });

  it("does not report the retired socket closing", async () => {
    const { first, events } = await opened();
    first.serverSend({
      goAway: {}
    });
    await flush();
    assert.ok(!events.some(event => event.startsWith("closed:")));
  });

  it("ignores a resumption update that is not resumable", async () => {
    const { network, first } = await opened();
    first.serverSend({
      sessionResumptionUpdate: {
        newHandle: "ignored"
      }
    });
    first.serverSend({
      goAway: {}
    });
    await flush();
    assert.deepEqual(setupOf(network.sockets[1]?.sent[0])?.sessionResumption, {});
  });

  it("reports a failed reconnect", async () => {
    const { network, first, events } = await opened();
    network.failConnect();
    first.serverSend({
      goAway: {}
    });
    await flush();
    assert.deepEqual(events, [
      `status:${LiveStatus.RECONNECTING}`,
      "closed:Reconnect failed: Could not reach the Live API"
    ]);
  });

  it("sends nothing but the setup on the next socket until the server has accepted it", async () => {
    const { session, second } = await reconnecting();
    session.sendAudio(PCM_BYTES);
    const isFrameSent = session.sendFrame(FRAME_BYTES);
    assert.equal(isFrameSent, false);
    assert.equal(second.sent.length, 1);
  });

  it("sends what was said meanwhile once the next socket is accepted, ahead of what is said from then on", async () => {
    const { session, second } = await reconnecting();
    const spoken = [Uint8Array.of(1, 1), Uint8Array.of(2, 2), Uint8Array.of(3, 3)];
    const [first, next, last] = spoken;
    assert.ok(first && next && last);
    session.sendAudio(first);
    session.sendAudio(next);
    second.serverSend({
      setupComplete: {}
    });
    session.sendAudio(last);
    const heard = second.sent.flatMap(message =>
      "realtimeInput" in message ? [message.realtimeInput.audio?.data] : []
    );
    assert.deepEqual(
      heard,
      spoken.map(pcm16 => Buffer.from(pcm16).toString("base64"))
    );
  });

  it("hears nothing more from the socket it left", async () => {
    const { first, second, events, audio } = await reconnecting();
    first.serverSend(ANSWER_PIECE);
    first.serverSend({
      goAway: {}
    });
    first.raiseError();
    second.serverSend({
      setupComplete: {}
    });
    first.serverSend(ANSWER_PIECE);
    assert.deepEqual(audio, []);
    assert.deepEqual(events, [`status:${LiveStatus.RECONNECTING}`, `status:${LiveStatus.LISTENING}`]);
  });

  it("says nothing more when it is disposed while reconnecting", async () => {
    const { session, second, events } = await reconnecting();
    await session.dispose();
    await flush();
    assert.deepEqual(events, [`status:${LiveStatus.RECONNECTING}`]);
    assert.equal(second.closes.length, 1);
  });
});

describe("a goAway in the middle of an answer", () => {
  // The first piece of the answer is heard, and the server has said that it is about to close
  async function leaving() {
    const fixture = await opened();
    fixture.first.serverSend(ANSWER_PIECE);
    fixture.first.serverSend({
      goAway: {
        timeLeft: "50s"
      }
    });
    await flush();
    return fixture;
  }

  it("goes on over the old socket, both ways", async () => {
    const { session, network, first, events, audio } = await leaving();
    first.serverSend(ANSWER_PIECE);
    session.sendAudio(PCM_BYTES);
    assert.equal(network.sockets.length, 1);
    assert.equal(first.sent.length, 2);
    assert.deepEqual(audio, [PCM_BYTES, PCM_BYTES]);
    assert.deepEqual(events, []);
  });

  it("takes over once the turn is complete, from the newest handle", async () => {
    const { network, first, events } = await leaving();
    first.serverSend({
      serverContent: {
        generationComplete: true
      }
    });
    first.serverSend({
      sessionResumptionUpdate: {
        resumable: true,
        newHandle: "after the answer"
      }
    });
    assert.equal(first.closes.length, 0);
    first.serverSend({
      serverContent: {
        turnComplete: true
      }
    });
    await flush();
    assert.equal(first.closes.length, 1);
    assert.deepEqual(setupOf(network.sockets[1]?.sent[0])?.sessionResumption, { handle: "after the answer" });
    assert.deepEqual(events, ["answerOver", `status:${LiveStatus.RECONNECTING}`, `status:${LiveStatus.LISTENING}`]);
  });

  it("takes over when the person interrupts it", async () => {
    const { network, first, events } = await leaving();
    first.serverSend({
      serverContent: {
        interrupted: true
      }
    });
    await flush();
    assert.equal(network.sockets.length, 2);
    assert.equal(events[0], "interrupted");
  });

  it("takes over when the server closes before the answer is over", async () => {
    const { network, first, events } = await leaving();
    first.serverClose({
      code: 1011,
      reason: "deadline expired"
    });
    await flush();
    assert.equal(network.sockets.length, 2);
    assert.deepEqual(events, ["answerOver", `status:${LiveStatus.RECONNECTING}`, `status:${LiveStatus.LISTENING}`]);
  });

  it("is let go by the app like any other", async () => {
    const { session, network, first } = await leaving();
    await session.dispose();
    await flush();
    assert.equal(first.closes.length, 1);
    assert.equal(network.sockets.length, 1);
  });
});

describe("the end of an answer", () => {
  it("is said once, whether it is heard to its end or interrupted", async () => {
    const { first, events } = await opened();
    const complete = {
      serverContent: {
        turnComplete: true
      }
    };
    first.serverSend(ANSWER_PIECE);
    first.serverSend(complete);
    first.serverSend(ANSWER_PIECE);
    first.serverSend({
      serverContent: {
        interrupted: true
      }
    });
    first.serverSend(complete);
    assert.deepEqual(events, ["answerOver", "interrupted", "answerOver"]);
  });
});

describe("live session dispose", () => {
  it("closes politely and stays silent afterwards", async () => {
    const { session, first, events } = await opened();
    await session.dispose();
    assert.deepEqual(first.closes, [
      {
        code: 1000,
        reason: "bye"
      }
    ]);
    assert.deepEqual(events, []);
    session.sendAudio(new Uint8Array([1]));
    assert.equal(first.sent.length, 1);
  });

  it("fails an open under way, and opens nothing afterwards", async () => {
    const { session, network, events } = setup(createFakeNetwork({ isSetupAnswered: false }));
    const pending = session.open();
    await session.dispose();
    await assert.rejects(pending, /Session ended/);
    await assert.rejects(session.open(), /Session ended/);
    assert.equal(network.sockets.length, 1);
    assert.deepEqual(events, []);
  });
});
