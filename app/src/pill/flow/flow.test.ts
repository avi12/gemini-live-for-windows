import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { EngineKind } from "@/contracts/live-engine.ts";
import { walkStates } from "@/lib/state-walk.ts";
import type { Flow, FlowEvent } from "@/pill/flow/flow.ts";
import { CardKind, engineToRun, FlowEventKind, isConnectCard, NO_CARD, step } from "@/pill/flow/flow.ts";
import type { KeyChecking } from "@/pill/flow/key-card.ts";
import { KeyCheckKind } from "@/pill/flow/key-card.ts";

// Not one path at a time: every state that any events can lead to, with every event on each

const PUBLIC_VOICE = "Soft";
const ACCOUNT_VOICE = "Polaris";

const ENGINES = Object.values(EngineKind);
const FACTS = [true, false].flatMap(hasApiKey =>
  [true, false].map(isRunning => ({
    hasApiKey,
    isRunning
  }))
);

const PLAIN_EVENTS = Object.values(FlowEventKind).flatMap(kind => {
  const isCarryingChoice = kind === FlowEventKind.PICK_ENGINE || kind === FlowEventKind.KEEP_VOICE;
  const isCarryingCheck =
    kind === FlowEventKind.KEY_CHANGED || kind === FlowEventKind.KEY_ANSWERED || kind === FlowEventKind.TAKE_KEY;
  return isCarryingChoice || isCarryingCheck ? [] : [{ kind }];
});
// Two checks of the key, alike in everything but which one they are
const CHECKS: KeyChecking[] = [{ kind: KeyCheckKind.CHECKING }, { kind: KeyCheckKind.CHECKING }];
const EVENTS: FlowEvent[] = [
  ...PLAIN_EVENTS,
  ...[...CHECKS, null].map(check => ({
    kind: FlowEventKind.KEY_CHANGED,
    check
  })),
  ...CHECKS.flatMap(check =>
    [null, "refused"].map(problem => ({
      kind: FlowEventKind.KEY_ANSWERED,
      check,
      problem
    }))
  ),
  ...CHECKS.map(check => ({
    kind: FlowEventKind.TAKE_KEY,
    check
  })),
  ...ENGINES.map(engine => ({
    kind: FlowEventKind.PICK_ENGINE,
    engine
  })),
  ...[PUBLIC_VOICE, ACCOUNT_VOICE].map(voice => ({
    kind: FlowEventKind.KEEP_VOICE,
    voice
  }))
];

// The only events that may change how Live is connected: each is the person's final word
const DECISIONS = new Set<FlowEvent["kind"]>([
  FlowEventKind.PICK_ENGINE,
  FlowEventKind.TAKE_KEY,
  FlowEventKind.KEEP_VOICE,
  FlowEventKind.DISCONNECTED
]);

// As if Google had answered: the card lists the public voice, and the account's too when it runs on it
function answered(flow: Flow) {
  const { card } = flow;
  if (card.kind !== CardKind.VOICES) {
    return flow;
  }

  const names = engineToRun(flow) === EngineKind.GOOGLE ? [PUBLIC_VOICE, ACCOUNT_VOICE] : [PUBLIC_VOICE];
  return {
    ...flow,
    card: {
      ...card,
      list: {
        ...card.list,
        voices: names.map(name => ({
          name,
          description: ""
        }))
      }
    }
  };
}

const STARTS: Flow[] = ENGINES.map(engine => ({
  card: NO_CARD,
  engine
}));

// Every state, and every event and circumstance on each with what comes of it
const { states: FLOWS, steps: STEPS } = walkStates({
  starts: STARTS,
  moves: EVENTS.flatMap(event =>
    FACTS.map(facts => ({
      event,
      facts
    }))
  ),
  next({ state, move }) {
    const { card, engine } = step({
      flow: state,
      ...move
    });
    return answered({
      card,
      engine
    });
  },
  // Two checks look the same written out, so each goes by its place in the list
  nameOf: flow =>
    JSON.stringify(flow, (_, value) => {
      const iCheck = CHECKS.indexOf(value);
      return iCheck < 0 ? value : `check ${iCheck}`;
    })
});

describe("the pill's flow, from every state with every event", () => {
  it("reaches every card on every engine", () => {
    for (const engine of ENGINES) {
      const kinds = new Set(FLOWS.filter(flow => flow.engine === engine).map(({ card }) => card.kind));
      assert.deepEqual([...kinds].sort(), Object.values(CardKind).sort());
    }
  });

  it("changes how Live is connected only on a decision", () => {
    for (const {
      state: flow,
      move: { event },
      next
    } of STEPS) {
      if (!DECISIONS.has(event.kind)) {
        assert.equal(next.engine, flow.engine, `${event.kind} from ${JSON.stringify(flow)}`);
      }
    }
  });

  it("always has a way out that changes nothing", () => {
    for (const flow of FLOWS) {
      const leaving = isConnectCard(flow.card) ? FlowEventKind.LEAVE_WAYS : FlowEventKind.CLOSE_VOICES;
      const left = step({
        flow,
        event: {
          kind: leaving
        },
        facts: {
          hasApiKey: true,
          isRunning: true
        }
      });
      assert.equal(left.card.kind, CardKind.NONE);
      assert.equal(left.engine, flow.engine);
      assert.equal(engineToRun(left), flow.engine);
    }
  });

  it("runs on something else than what is saved only while the account's voices are tried", () => {
    for (const flow of FLOWS) {
      const isTrial = engineToRun(flow) !== flow.engine;
      if (isTrial) {
        assert.equal(flow.card.kind, CardKind.VOICES);
        assert.equal(engineToRun(flow), EngineKind.GOOGLE);
      }
    }
  });

  it("goes on with the account only for a voice that needs it", () => {
    for (const {
      state: flow,
      move: { event },
      next
    } of STEPS) {
      const isTrial = engineToRun(flow) !== flow.engine;
      const isKept = isTrial && event.kind === FlowEventKind.KEEP_VOICE;
      if (isKept) {
        assert.equal(next.engine, event.voice === ACCOUNT_VOICE ? EngineKind.GOOGLE : flow.engine);
      }
    }
  });

  it("stays off the account while it is not known yet what Live has without it", () => {
    const [facts] = FACTS;
    assert.ok(facts);
    let flow: Flow = {
      card: NO_CARD,
      engine: EngineKind.ANONYMOUS
    };
    // Not `answered` in between: the first list is still on its way when the account's takes its place
    for (const kind of [FlowEventKind.OPEN_VOICES, FlowEventKind.ACCOUNT_FOUND]) {
      flow = step({
        flow,
        event: {
          kind
        },
        facts
      });
    }

    assert.equal(engineToRun(flow), EngineKind.GOOGLE);
    const { engine } = step({
      flow,
      event: {
        kind: FlowEventKind.KEEP_VOICE,
        voice: PUBLIC_VOICE
      },
      facts
    });
    assert.equal(engine, EngineKind.ANONYMOUS);
  });

  it("goes on with a key only while the card says its check took it, and starts nothing over otherwise", () => {
    for (const { state, move, next } of STEPS) {
      const { event } = move;
      if (event.kind !== FlowEventKind.TAKE_KEY) {
        continue;
      }

      const said = state.card.kind === CardKind.KEY ? state.card.check : null;
      const isTaken = said?.kind === KeyCheckKind.ACCEPTED && said.answered === event.check;
      assert.deepEqual(
        next,
        isTaken
          ? {
              card: NO_CARD,
              engine: EngineKind.API_KEY
            }
          : state
      );
      const { isRenewed } = step({
        flow: state,
        ...move
      });
      assert.equal(isRenewed, isTaken);
    }
  });

  it("says a key was taken or refused only for the check the card waits for", () => {
    for (const {
      state: { card },
      move: { event },
      next
    } of STEPS) {
      const said = next.card.kind === CardKind.KEY ? next.card.check : null;
      const last = card.kind === CardKind.KEY ? card.check : null;
      const isAnswer = said !== null && said !== last && said.kind !== KeyCheckKind.CHECKING;
      if (isAnswer) {
        assert.equal(event.kind, FlowEventKind.KEY_ANSWERED);
        assert.equal(event.check, last);
      }
    }
  });

  it("forgets what it said about the key once the key card is left, and opens it with nothing said", () => {
    for (const { state, next } of STEPS) {
      const said = next.card.kind === CardKind.KEY ? next.card.check : null;
      const isNew = state.card.kind !== CardKind.KEY;
      assert.ok(!isNew || said === null);
    }
  });

  it("closes the card on every choice of a way, the one in use included", () => {
    for (const {
      move: { event, facts },
      next
    } of STEPS) {
      if (event.kind !== FlowEventKind.PICK_ENGINE) {
        continue;
      }

      const isKeyMissing = event.engine === EngineKind.API_KEY && !facts.hasApiKey;
      assert.equal(next.card.kind, isKeyMissing ? CardKind.KEY : CardKind.NONE);
    }
  });
});
