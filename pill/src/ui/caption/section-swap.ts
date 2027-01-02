import { Motion } from "@/ui/motion/motion.ts";

// The card's sections take turns in one place. The one before is taken out, the next comes in a moment
// later, and the card's height glides from the one's to the other's over both.
export const SwapKind = {
  RESTING: "resting",
  // Nothing shows: the next section waits for the glide to be on, so it starts from the last one's height
  LEAVING: "leaving",
  // The section is in, and the card still glides to its height
  ARRIVING: "arriving"
} as const;
type SwapKind = (typeof SwapKind)[keyof typeof SwapKind];

// How far the card has got: the section it came to last, and whether its height is at rest there
export interface Reached<Section> {
  section: Section;
  isAtRest: boolean;
}

// Worked out from the section the card should show, so there is no moment when the two disagree
export function swapOf<Section>({ section, reached }: { section: Section; reached: Reached<Section> }) {
  if (section !== reached.section) {
    return SwapKind.LEAVING;
  }

  return reached.isAtRest ? SwapKind.RESTING : SwapKind.ARRIVING;
}

// What the card has got to once the swap's step is over, and how long the step takes
export function swapStep<Section>({
  kind,
  section
}: {
  kind: Exclude<SwapKind, typeof SwapKind.RESTING>;
  section: Section;
}) {
  const isIn = kind === SwapKind.ARRIVING;
  return {
    milliseconds: isIn ? Motion.SWAP_MILLISECONDS : 0,
    reached: {
      section,
      isAtRest: isIn
    }
  };
}
