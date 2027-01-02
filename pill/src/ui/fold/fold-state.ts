// The pill's two forms, and the capsule on its way from one to the other
export const FoldKind = {
  UNFOLDED: "unfolded",
  FOLDING: "folding",
  // The orb alone
  FOLDED: "folded",
  UNFOLDING: "unfolding"
} as const;
export type FoldKind = (typeof FoldKind)[keyof typeof FoldKind];

export const FoldEvent = {
  CLICKED: "clicked",
  // The capsule has come to its new width
  GLIDED: "glided"
} as const;
type FoldEvent = (typeof FoldEvent)[keyof typeof FoldEvent];

// A click always turns it round, mid-glide too
const NEXT_FOLDS: Record<FoldKind, Record<FoldEvent, FoldKind>> = {
  [FoldKind.UNFOLDED]: {
    [FoldEvent.CLICKED]: FoldKind.FOLDING,
    [FoldEvent.GLIDED]: FoldKind.UNFOLDED
  },
  [FoldKind.FOLDING]: {
    [FoldEvent.CLICKED]: FoldKind.UNFOLDING,
    [FoldEvent.GLIDED]: FoldKind.FOLDED
  },
  [FoldKind.FOLDED]: {
    [FoldEvent.CLICKED]: FoldKind.UNFOLDING,
    [FoldEvent.GLIDED]: FoldKind.FOLDED
  },
  [FoldKind.UNFOLDING]: {
    [FoldEvent.CLICKED]: FoldKind.FOLDING,
    [FoldEvent.GLIDED]: FoldKind.UNFOLDED
  }
};

export function nextFold({ kind, event }: { kind: FoldKind; event: FoldEvent }) {
  return NEXT_FOLDS[kind][event];
}

// It has the orb's form from the click on: what is in the pill changes as the glide starts
export function isFoldedForm(kind: FoldKind) {
  return kind === FoldKind.FOLDING || kind === FoldKind.FOLDED;
}

export function isFoldGliding(kind: FoldKind) {
  return kind === FoldKind.FOLDING || kind === FoldKind.UNFOLDING;
}
