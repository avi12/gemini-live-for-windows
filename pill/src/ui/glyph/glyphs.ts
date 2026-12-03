// Icons drawn as a path rather than from the font: Material Symbols Rounded, filled, on a 24 px grid
// (taken from the upstream variable font at FILL 1, weight 400)
export const GlyphPath = {
  // "extension", on a 20 px grid for buttons
  EXTENSION:
    "M4.5 17Q3.88 17 3.44 16.56Q3 16.12 3 15.5V12.46Q3 12.25 3.12 12.11Q3.25 11.98 3.46 11.94Q4.12 11.77 4.56 11.25Q5 10.73 5 10Q5 9.31 4.56 8.77Q4.12 8.23 3.46 8.06Q3.27 8.02 3.14 7.88Q3 7.75 3 7.54V4.5Q3 3.9 3.44 3.45Q3.88 3 4.5 3H7.53Q7.71 2.12 8.4 1.56Q9.08 1 10 1Q10.9 1 11.58 1.56Q12.27 2.12 12.44 3H15.5Q16.1 3 16.55 3.45Q17 3.9 17 4.5V7.56Q17.88 7.73 18.44 8.42Q19 9.1 19 10Q19 10.92 18.44 11.6Q17.88 12.29 17 12.46V15.5Q17 16.12 16.55 16.56Q16.1 17 15.5 17Z",
  FOLDER:
    "M4 20Q3.18 20 2.59 19.41Q2 18.82 2 18V6Q2 5.18 2.59 4.59Q3.18 4 4 4H9.18Q9.58 4 9.94 4.15Q10.3 4.3 10.58 4.57L12 6H20Q20.83 6 21.41 6.59Q22 7.18 22 8V18Q22 18.82 21.41 19.41Q20.83 20 20 20Z"
} as const;

// Material Symbols Rounded code points. The bundled font holds only these: re-run
// scripts/subset-icons.py after adding one.
export const Glyph = {
  CHECK: "\uE668",
  COPY: "\uE14D",
  CHEVRON_DOWN: "\uE5CF",
  CLOSE: "\uE5CD",
  DISPLAY: "\uE30C",
  GEAR: "\uE8B8",
  LAUNCH: "\uE895",
  LINK: "\uE250",
  SEARCH: "\uEF7A",
  // Gear menu
  MICROPHONE: "\uE31D",
  HEADSET: "\uE311",
  CAMERA: "\uE04B",
  SCREEN_SHARE: "\uE0E2",
  CLOUD: "\uF15C",
  ACCOUNT: "\uF20B",
  KEY: "\uE73C",
  EDIT: "\uF097",
  EXTENSION: "\uE87B",
  SYNC: "\uE627",
  RESTART: "\uF053",
  SCHEDULE: "\uEFD6",
  POWER: "\uF8C7"
} as const;
export type Glyph = (typeof Glyph)[keyof typeof Glyph];
