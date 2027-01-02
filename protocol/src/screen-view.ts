/** The kinds of block in the screen's text */
export const BlockKind = {
  HEADING: "heading",
  PARAGRAPH: "paragraph"
} as const;
export type BlockKind = (typeof BlockKind)[keyof typeof BlockKind];

export interface Block {
  kind: BlockKind;
  text: string;
}

/** The text of the window on the shared screen */
export interface ScreenView {
  title: string;
  app: string;
  blocks: Block[];
  version: string;
}
