import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { BREATHING_GLOW, GlowMode, REST_GLOW } from "@gemini-live/protocol/view";

import { followGlow } from "@/pill/glow/glow-state.ts";

function rmsAt(decibels: number) {
  return 10 ** (decibels / 20);
}

function geminiLevel(rms: number) {
  return followGlow({
    glow: REST_GLOW,
    rms,
    isUser: false
  }).level;
}

describe("glow", () => {
  it("rests and breathes with no level", () => {
    assert.deepEqual(REST_GLOW, {
      mode: GlowMode.REST,
      level: 0,
      isUser: false
    });
    assert.deepEqual(BREATHING_GLOW, {
      mode: GlowMode.BREATHE,
      level: 0,
      isUser: false
    });
  });

  it("maps RMS by decibels as the Google app does: -50 dBFS to 0, -28 to 1, -39 to half", () => {
    assert.equal(geminiLevel(rmsAt(-50)), 0);
    assert.equal(geminiLevel(rmsAt(-28)), 1);
    assert.equal(geminiLevel(rmsAt(-39)), 0.5);
  });

  it("follows Gemini's voice to the hundredth", () => {
    assert.deepEqual(
      followGlow({
        glow: REST_GLOW,
        rms: rmsAt(-40),
        isUser: false
      }),
      {
        mode: GlowMode.LEVEL,
        level: 0.45,
        isUser: false
      }
    );
  });

  it("clamps to 0..1", () => {
    assert.equal(geminiLevel(3), 1);
    assert.equal(geminiLevel(rmsAt(-10)), 1);
    assert.equal(geminiLevel(-1), 0);
    assert.equal(geminiLevel(0), 0);
    assert.equal(geminiLevel(rmsAt(-70)), 0);
  });

  it("lets Gemini's voice keep the glow while the user is below -50 dBFS", () => {
    const gemini = followGlow({
      glow: REST_GLOW,
      rms: rmsAt(-35),
      isUser: false
    });
    assert.equal(
      followGlow({
        glow: gemini,
        rms: rmsAt(-55),
        isUser: true
      }),
      gemini
    );
  });

  it("follows a user who speaks up", () => {
    assert.deepEqual(
      followGlow({
        glow: REST_GLOW,
        rms: rmsAt(-39),
        isUser: true
      }),
      {
        mode: GlowMode.LEVEL,
        level: 0.5,
        isUser: true
      }
    );
  });

  it("follows Gemini even when silent", () => {
    assert.equal(
      followGlow({
        glow: REST_GLOW,
        rms: 0,
        isUser: false
      }).mode,
      GlowMode.LEVEL
    );
  });
});
