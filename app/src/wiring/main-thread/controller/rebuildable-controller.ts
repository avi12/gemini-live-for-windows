import type { PillCarry, PillController } from "@/pill/controller.ts";
import { CardKind } from "@/pill/flow/flow.ts";
import { SessionKind } from "@/pill/session/state/session.ts";

// One build of the controller's logic: the controller, what lets go of its subscriptions, and what takes
// them up again
interface ControllerLogic {
  readonly controller: Pick<PillController, "isRunning" | "view" | "onTrigger" | "handOver">;
  stop(): void;
  resume(): void;
}

interface Live<Logic extends ControllerLogic> {
  logic: Logic;
}

/** No conversation runs or is on its way, and no card is up: nothing of the person's is under way. */
export function isAtRest({ session, conversation, card }: PillCarry["state"]) {
  const isOnItsWay = session.kind === SessionKind.STARTING;
  return conversation === undefined && !isOnItsWay && card.kind === CardKind.NONE;
}

// Swaps in logic of the newest code over the same state. The old logic lets go first, as some of what it
// holds takes one listener only (the window's actions, the update events); a build that fails (a file
// saved half way) gives the state back and the old logic takes its subscriptions up again, serving the
// window as it was. A top-level function, so a dev hot swap of this file replaces it too.
function rebuildLogic<Logic extends ControllerLogic>({
  live,
  build
}: {
  live: Live<Logic>;
  build: (carried: PillCarry) => Logic;
}) {
  const previous = live.logic;
  const carried = previous.controller.handOver();
  previous.stop();
  try {
    live.logic = build(carried);
  } catch (error) {
    carried.takeBack();
    previous.resume();
    throw error;
  }

  return { isConversationCarried: carried.state.conversation !== undefined };
}

// A controller whose logic can be made again (a dev hot swap) while what it runs over stays. Callers hold
// this one object, so they always reach the newest logic.
export function createRebuildableController<Logic extends ControllerLogic>(
  build: (carried: PillCarry | undefined) => Logic
) {
  const live: Live<Logic> = { logic: build(undefined) };

  return {
    get isRunning() {
      return live.logic.controller.isRunning;
    },
    view: () => live.logic.controller.view(),
    onTrigger: (...trigger: Parameters<PillController["onTrigger"]>) => live.logic.controller.onTrigger(...trigger),
    // Answers whether a conversation in progress was carried over
    rebuild: () =>
      rebuildLogic({
        live,
        build
      }),
    dispose: () => live.logic.stop()
  };
}
