// How an open menu goes away: nothing closes it yet, an item was chosen (it goes at once), or it was
// dismissed and plays its exit motion first. The first of the two to happen is the way it goes.
export const LeavingKind = {
  STAYING: "staying",
  CHOSEN: "chosen",
  DISMISSED: "dismissed"
} as const;

export type Leaving<Visual> =
  | { kind: typeof LeavingKind.STAYING }
  | { kind: typeof LeavingKind.CHOSEN }
  | {
      kind: typeof LeavingKind.DISMISSED;
      // What the exit motion faded and sank, put back once the menu has closed
      visual: Visual;
    };

export const STAYING = { kind: LeavingKind.STAYING } as const;

export function leaveBy<Visual>({ leaving, way }: { leaving: Leaving<Visual>; way: Leaving<Visual> }) {
  return leaving.kind === LeavingKind.STAYING ? way : leaving;
}
