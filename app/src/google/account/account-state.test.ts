import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { BrowserCookie } from "@gemini-live/protocol/google-session";

import { walkStates } from "@/lib/state-walk.ts";

import { type AccountEvent, AccountEventKind, AccountKind, cookiesOf, step, UNREAD_ACCOUNT } from "./account-state.ts";

// Every state that any events can lead to, with every event on each. Who has the account only ever counts
// up, so states that differ in that alone are one and the same here.

function sessionOf(value: string) {
  const cookies: BrowserCookie[] = [
    {
      name: "SID",
      value,
      domain: ".google.com",
      path: "/",
      secure: true,
      httpOnly: true
    }
  ];
  return cookies;
}

const SAVED = sessionOf("saved");
const NEXT = sessionOf("next");

const EVENTS: AccountEvent[] = [
  {
    kind: AccountEventKind.LOADED,
    cookies: SAVED
  },
  {
    kind: AccountEventKind.RENEWED,
    lines: ["SIDCC=fresh; Domain=.google.com; Path=/; Secure"],
    host: "gemini.google.com",
    nowMs: 0
  },
  {
    kind: AccountEventKind.REPLACED,
    cookies: NEXT
  },
  {
    kind: AccountEventKind.REPLACED,
    cookies: []
  }
];

const { states, steps } = walkStates({
  starts: [UNREAD_ACCOUNT],
  moves: EVENTS,
  next: ({ state, move }) =>
    step({
      state,
      event: move
    }),
  nameOf: state => JSON.stringify([state.kind, cookiesOf(state).map(({ name, value }) => [name, value])])
});

describe("the account's states", () => {
  it("reaches each kind, and is read for good", () => {
    assert.deepEqual(new Set(states.map(({ kind }) => kind)), new Set(Object.values(AccountKind)));
    for (const { state, next } of steps) {
      assert.ok(state.kind !== AccountKind.READ || next.kind === AccountKind.READ);
    }
  });

  it("changes hands with every sign-in and sign-out, and with nothing else", () => {
    for (const { state, move, next } of steps) {
      assert.equal(next.holder !== state.holder, move.kind === AccountEventKind.REPLACED);
    }
  });

  it("takes the saved sign-in only while it has none", () => {
    for (const { state, next } of steps.filter(each => each.move.kind === AccountEventKind.LOADED)) {
      const isTaken = state.kind === AccountKind.UNREAD;
      assert.equal(next !== state, isTaken);
      assert.ok(!isTaken || cookiesOf(next) === SAVED);
    }
  });

  it("keeps who is signed in when Google renews some of the cookies", () => {
    for (const { state, next } of steps.filter(each => each.move.kind === AccountEventKind.RENEWED)) {
      const kept = cookiesOf(next).filter(({ name }) => name === "SID");
      assert.deepEqual(
        kept,
        cookiesOf(state).filter(({ name }) => name === "SID")
      );
    }
  });
});
